import { describe, expect, test } from 'vitest';
import { CRASH_STATUS_LAG_SECONDS } from './controllers/kubelet';
import { eventsFor } from './events';
import { createState } from './state';
import { getObject } from './store';
import { applyManifest, podManifest } from './testing';
import { advance, advanceUntil } from './tick';
import { deleteObject } from './api/objects';

const fresh = () => createState({ seed: 'pods' });

function pod(state: ReturnType<typeof fresh>, name: string) {
  const p = getObject(state, 'Pod', name);
  if (!p) throw new Error(`no pod ${name}`);
  return p;
}

describe('pod lifecycle', () => {
  test('a pod is scheduled, pulls its image and runs', () => {
    let { state } = applyManifest(fresh(), podManifest('web'));
    expect(pod(state, 'web').status.phase).toBe('Pending');
    state = advance(state, 1).state;
    expect(pod(state, 'web').spec.nodeName).toMatch(/^node-/);
    state = advance(state, 1).state;
    expect(pod(state, 'web').status.containerStatuses![0]!.state.waiting?.reason).toBe('ContainerCreating');
    state = advanceUntil(state, (s) => pod(s, 'web').status.phase === 'Running', 20).state;
    const p = pod(state, 'web');
    expect(p.status.containerStatuses![0]!.ready).toBe(true);
    expect(p.status.podIP).toMatch(/^10\.244\.\d+\.\d+$/);
    expect(eventsFor(state, { kind: 'Pod', name: 'web' }).map((e) => e.reason)).toEqual([
      'Scheduled',
      'Pulling',
      'Pulled',
      'Created',
      'Started',
    ]);
    const pulled = eventsFor(state, { kind: 'Pod', name: 'web' }).find((e) => e.reason === 'Pulled')!;
    expect(pulled.message).toMatch(
      /^Successfully pulled image "nginx:1.27" in [\d.]+m?s \([\d.]+m?s including waiting\)\. Image size: \d+ bytes\.$/,
    );
    expect(pulled.involvedObject.fieldPath).toBe('spec.containers{app}');
  });

  test('a second pod on the same node finds the image already present', () => {
    let { state } = applyManifest(createState({ nodes: [{ name: 'only' }] }), podManifest('a'));
    state = advance(state, 15).state;
    state = applyManifest(state, podManifest('b')).state;
    state = advance(state, 5).state;
    const reasons = eventsFor(state, { kind: 'Pod', name: 'b' }).map((e) => e.message);
    expect(reasons).toContain(
      'Container image "nginx:1.27" already present on machine and can be accessed by the pod',
    );
  });

  test('a crashing container restarts with exponential back-off', () => {
    let { state } = applyManifest(
      fresh(),
      podManifest('crash', { image: 'busybox:1.37', command: ['sh', '-c', 'echo "starting app"; exit 1'] }),
    );
    state = advanceUntil(
      state,
      (s) => (pod(s, 'crash').status.containerStatuses?.[0]?.restartCount ?? 0) >= 1,
      30,
    ).state;
    // First restart happens right away.
    let cs = pod(state, 'crash').status.containerStatuses![0]!;
    expect(cs.lastState.terminated?.exitCode).toBe(1);
    // Restarts get further apart: 10s, 20s, 40s...
    const restartTimes: number[] = [];
    let last = cs.restartCount;
    for (let i = 0; i < 200; i++) {
      state = advance(state, 1).state;
      cs = pod(state, 'crash').status.containerStatuses![0]!;
      if (cs.restartCount !== last) {
        restartTimes.push(state.time);
        last = cs.restartCount;
      }
    }
    const gaps = restartTimes.slice(1).map((t, i) => t - restartTimes[i]!);
    // Each gap is the 1s the process runs plus the back-off (20s, 40s, 80s).
    expect(gaps.slice(0, 3)).toEqual([21, 41, 81]);
    expect(pod(state, 'crash').status.phase).toBe('Running');
  });

  test('during a long back-off the container shows CrashLoopBackOff, after showing Terminated for a while', () => {
    let { state } = applyManifest(
      fresh(),
      podManifest('crash', { image: 'busybox:1.37', command: ['sh', '-c', 'exit 1'] }),
    );
    // Get to a back-off longer than the status lag.
    state = advanceUntil(
      state,
      (s) => (pod(s, 'crash').status.containerStatuses?.[0]?.restartCount ?? 0) >= 4,
      400,
    ).state;
    state = advanceUntil(
      state,
      (s) => Boolean(pod(s, 'crash').status.containerStatuses?.[0]?.state.terminated),
      20,
    ).state;
    const crashedAt = state.time;
    state = advance(state, CRASH_STATUS_LAG_SECONDS - 1).state;
    expect(pod(state, 'crash').status.containerStatuses![0]!.state.terminated?.reason).toBe('Error');
    state = advance(state, 2).state;
    const cs = pod(state, 'crash').status.containerStatuses![0]!;
    expect(cs.state.waiting?.reason).toBe('CrashLoopBackOff');
    expect(cs.state.waiting?.message).toMatch(
      /^back-off 1m20s restarting failed container=app pod=crash_default\(/,
    );
    expect(state.time - crashedAt).toBeGreaterThanOrEqual(CRASH_STATUS_LAG_SECONDS);
  });

  test('restartPolicy Never: exit 0 → Succeeded, non-zero → Failed', () => {
    let state = applyManifest(
      fresh(),
      podManifest(
        'ok',
        { image: 'busybox:1.37', command: ['sh', '-c', 'echo done'] },
        { restartPolicy: 'Never' },
      ),
    ).state;
    state = applyManifest(
      state,
      podManifest(
        'bad',
        { image: 'busybox:1.37', command: ['sh', '-c', 'echo oops; exit 2'] },
        { restartPolicy: 'Never' },
      ),
    ).state;
    state = advance(state, 20).state;
    expect(pod(state, 'ok').status.phase).toBe('Succeeded');
    expect(pod(state, 'ok').status.containerStatuses![0]!.state.terminated).toMatchObject({
      exitCode: 0,
      reason: 'Completed',
    });
    expect(pod(state, 'bad').status.phase).toBe('Failed');
    expect(pod(state, 'bad').status.containerStatuses![0]!.state.terminated).toMatchObject({
      exitCode: 2,
      reason: 'Error',
    });
    expect(state.podRuntime[pod(state, 'ok').metadata.uid]!.containers.app!.logs).toEqual(['done']);
  });

  test('a missing image fails with ErrImagePull then ImagePullBackOff', () => {
    let { state } = applyManifest(fresh(), podManifest('bad', { image: 'nginx:9.99-does-not-exist' }));
    state = advanceUntil(
      state,
      (s) => pod(s, 'bad').status.containerStatuses?.[0]?.state.waiting?.reason === 'ErrImagePull',
      30,
    ).state;
    const failed = eventsFor(state, { kind: 'Pod', name: 'bad' }).filter((e) => e.reason === 'Failed');
    expect(failed.map((e) => e.message)).toEqual([
      'Failed to pull image "nginx:9.99-does-not-exist": rpc error: code = NotFound desc = failed to pull and unpack image "docker.io/library/nginx:9.99-does-not-exist": failed to resolve reference "docker.io/library/nginx:9.99-does-not-exist": docker.io/library/nginx:9.99-does-not-exist: not found',
      'Error: ErrImagePull',
    ]);
    state = advanceUntil(
      state,
      (s) => pod(s, 'bad').status.containerStatuses?.[0]?.state.waiting?.reason === 'ImagePullBackOff',
      30,
    ).state;
    expect(pod(state, 'bad').status.phase).toBe('Pending');
    const reasons = eventsFor(state, { kind: 'Pod', name: 'bad' }).map((e) => `${e.reason}:${e.message}`);
    expect(reasons).toContain('BackOff:Back-off pulling image "nginx:9.99-does-not-exist"');
    expect(reasons).toContain('Failed:Error: ImagePullBackOff');
  });

  test('fixing the image of a pod in pull back-off starts it at once (back-off is per image)', () => {
    let { state } = applyManifest(fresh(), podManifest('fixme', { image: 'nginx:1.27-typo' }));
    state = advance(state, 78).state;
    expect(pod(state, 'fixme').status.containerStatuses![0]!.state.waiting?.reason).toMatch(
      /ErrImagePull|ImagePullBackOff/,
    );
    state = applyManifest(state, podManifest('fixme', { image: 'nginx:1.27' })).state;
    state = advance(state, 1).state;
    expect(pod(state, 'fixme').status.containerStatuses![0]!.image).toMatch(/nginx:1\.27$/);
    state = advance(state, 7).state;
    const cs = pod(state, 'fixme').status.containerStatuses![0]!;
    expect(cs.state.running).toBeDefined();
    expect(cs.restartCount).toBe(0);
  });

  test('changing the image of a running pod restarts the container with the new image', () => {
    let { state } = applyManifest(fresh(), podManifest('running', { image: 'nginx:1.27' }));
    state = advance(state, 20).state;
    const firstLogs = state.podRuntime[pod(state, 'running').metadata.uid]!.containers.app!.logs;
    state = applyManifest(state, podManifest('running', { image: 'nginx:1.28' })).state;
    state = advance(state, 1).state;
    const killing = eventsFor(state, { kind: 'Pod', name: 'running' }).filter((e) => e.reason === 'Killing');
    expect(killing.map((e) => e.message)).toEqual(['Container app definition changed, will be restarted']);
    state = advance(state, 10).state;
    const p = pod(state, 'running');
    const cs = p.status.containerStatuses![0]!;
    expect(cs.state.running).toBeDefined();
    expect(cs.image).toBe('docker.io/library/nginx:1.28');
    expect(cs.restartCount).toBe(1);
    expect(cs.lastState.terminated).toMatchObject({ reason: 'Completed', exitCode: 0 });
    expect(state.podRuntime[p.metadata.uid]!.containers.app!.previousLogs).toEqual(firstLogs);
  });

  test('a running pod switched to a missing image stays Running while the pull fails', () => {
    let { state } = applyManifest(fresh(), podManifest('p', { image: 'nginx:1.27' }));
    state = advance(state, 20).state;
    const oldId = pod(state, 'p').status.containerStatuses![0]!.containerID;
    state = applyManifest(state, podManifest('p', { image: 'nginx:1.27-typo' })).state;
    state = advance(state, 40).state;
    const p = pod(state, 'p');
    const cs = p.status.containerStatuses![0]!;
    expect(p.status.phase).toBe('Running');
    expect(cs.state.waiting?.reason).toMatch(/ErrImagePull|ImagePullBackOff/);
    expect(cs.restartCount).toBe(0);
    expect(cs.containerID).toBe(oldId);
    expect(cs.lastState.terminated).toMatchObject({ reason: 'Completed', exitCode: 0 });
  });

  test('an unknown Docker Hub repository fails with "pull access denied"', () => {
    let { state } = applyManifest(fresh(), podManifest('t2', { image: 'ngnix:1.27' }));
    state = advance(state, 10).state;
    const failed = eventsFor(state, { kind: 'Pod', name: 't2' }).find((e) => e.reason === 'Failed')!;
    expect(failed.message).toBe(
      'Failed to pull image "ngnix:1.27": failed to pull and unpack image "docker.io/library/ngnix:1.27": failed to resolve reference "docker.io/library/ngnix:1.27": pull access denied, repository does not exist or may require authorization: server message: insufficient_scope: authorization failed',
    );
  });

  test('a pod no node can take stays Pending with the real FailedScheduling message', () => {
    let { state } = applyManifest(
      createState({ nodes: [{ name: 'cp', controlPlane: true }, { name: 'w1' }, { name: 'w2' }] }),
      podManifest('pending', {}, { nodeSelector: { disktype: 'ssd' } }),
    );
    state = advance(state, 3).state;
    const p = pod(state, 'pending');
    expect(p.spec.nodeName).toBeUndefined();
    const ev = eventsFor(state, { kind: 'Pod', name: 'pending' });
    expect(ev).toHaveLength(1);
    expect(ev[0]!.message).toBe(
      "0/3 nodes are available: 1 node(s) had untolerated taint(s), 2 node(s) didn't match Pod's node affinity/selector. preemption: 0/3 nodes are available: 3 Preemption is not helpful for scheduling.",
    );
  });

  test('deleting a pod stops its containers gracefully', () => {
    let state = applyManifest(fresh(), podManifest('web')).state;
    state = applyManifest(
      state,
      podManifest(
        'slow',
        { image: 'busybox:1.37', command: ['sleep', '3600'] },
        { terminationGracePeriodSeconds: 30 },
      ),
    ).state;
    state = advance(state, 15).state;
    state = structuredClone(state);
    expect(deleteObject(state, 'Pod', 'web', 'default').ok).toBe(true);
    expect(deleteObject(state, 'Pod', 'slow', 'default').ok).toBe(true);
    state = advance(state, 4).state;
    expect(getObject(state, 'Pod', 'web')).toBeUndefined();
    // `sleep` as PID 1 ignores SIGTERM, so it is killed at the end of the grace period.
    expect(pod(state, 'slow').metadata.deletionTimestamp).toBeDefined();
    state = advance(state, 30).state;
    expect(getObject(state, 'Pod', 'slow')).toBeUndefined();
  });
});
