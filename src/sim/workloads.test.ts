import { describe, expect, test } from 'vitest';
import { deleteObject, patchObject } from './api/objects';
import { ownedReplicaSets, revisionOf } from './controllers/deployment';
import { eventsFor } from './events';
import { killNode, restoreNode } from './faults';
import { createState } from './state';
import { getObject, listObjects } from './store';
import { applyManifest, deploymentManifest, pods, runningPods, serviceManifest } from './testing';
import { advance, advanceUntil, settleControllers } from './tick';
import type { SimState } from './types';

const fresh = () => createState({ seed: 'workloads' });

function deploy(state: SimState, name = 'web') {
  return getObject(state, 'Deployment', name)!;
}

function settle(state: SimState, name = 'web', replicas = 3) {
  const r = advanceUntil(
    state,
    (s) => {
      const d = getObject(s, 'Deployment', name);
      return (
        !!d &&
        d.status.observedGeneration === d.metadata.generation &&
        (d.status.availableReplicas ?? 0) === replicas &&
        (d.status.updatedReplicas ?? 0) === replicas &&
        (d.status.replicas ?? 0) === replicas &&
        pods(s, name).length === replicas
      );
    },
    400,
  );
  expect(r.reached).toBe(true);
  return r.state;
}

function setImage(state: SimState, image: string, name = 'web'): SimState {
  const draft = structuredClone(state);
  const res = patchObject(draft, 'Deployment', name, 'default', (o) => {
    if (o.kind === 'Deployment') o.spec.template.spec.containers[0]!.image = image;
  });
  expect(res.ok).toBe(true);
  return draft;
}

describe('deployments', () => {
  test('a deployment creates a ReplicaSet which creates pods', () => {
    let { state } = applyManifest(fresh(), deploymentManifest('web'));
    state = settle(state);
    const rss = ownedReplicaSets(state, deploy(state));
    expect(rss).toHaveLength(1);
    const rs = rss[0]!;
    expect(rs.metadata.name).toMatch(/^web-[bcdfghjklmnpqrstvwxz2456789]{10}$/);
    expect(revisionOf(rs)).toBe(1);
    for (const p of pods(state, 'web')) {
      expect(p.metadata.name).toMatch(new RegExp(`^${rs.metadata.name}-[bcdfghjklmnpqrstvwxz2456789]{5}$`));
      expect(p.metadata.ownerReferences?.[0]).toMatchObject({
        kind: 'ReplicaSet',
        name: rs.metadata.name,
        controller: true,
      });
      expect(p.metadata.labels?.['pod-template-hash']).toBe(rs.metadata.name.slice(4));
    }
    expect(eventsFor(state, { kind: 'Deployment', name: 'web' }).map((e) => e.message)).toEqual([
      `Scaled up replica set ${rs.metadata.name} from 0 to 3`,
    ]);
    expect(eventsFor(state, { kind: 'ReplicaSet', name: rs.metadata.name }).map((e) => e.reason)).toEqual([
      'SuccessfulCreate',
      'SuccessfulCreate',
      'SuccessfulCreate',
    ]);
    const d = deploy(state);
    expect(d.metadata.annotations?.['deployment.kubernetes.io/revision']).toBe('1');
    expect(d.status.conditions?.map((c) => [c.type, c.status, c.reason])).toEqual([
      ['Available', 'True', 'MinimumReplicasAvailable'],
      ['Progressing', 'True', 'NewReplicaSetAvailable'],
    ]);
  });

  test('a deleted pod is replaced (self-healing)', () => {
    let state = settle(applyManifest(fresh(), deploymentManifest('web')).state);
    const victim = pods(state, 'web')[0]!.metadata.name;
    state = structuredClone(state);
    deleteObject(state, 'Pod', victim, 'default');
    state = advance(state, 1).state;
    expect(pods(state, 'web').filter((p) => !p.metadata.deletionTimestamp)).toHaveLength(3);
    state = settle(state);
    expect(pods(state, 'web').map((p) => p.metadata.name)).not.toContain(victim);
  });

  test('scaling up and down', () => {
    let state = settle(applyManifest(fresh(), deploymentManifest('web')).state);
    state = structuredClone(state);
    patchObject(state, 'Deployment', 'web', 'default', (o) => {
      if (o.kind === 'Deployment') o.spec.replicas = 5;
    });
    state = settle(state, 'web', 5);
    state = structuredClone(state);
    patchObject(state, 'Deployment', 'web', 'default', (o) => {
      if (o.kind === 'Deployment') o.spec.replicas = 2;
    });
    state = settle(state, 'web', 2);
    const msgs = eventsFor(state, { kind: 'Deployment', name: 'web' }).map((e) =>
      e.message.replace(/web-\w+/, 'web-<h>'),
    );
    expect(msgs).toEqual([
      'Scaled up replica set web-<h> from 0 to 3',
      'Scaled up replica set web-<h> from 3 to 5',
      'Scaled down replica set web-<h> from 5 to 2',
    ]);
  });

  test('rolling update respects maxSurge and maxUnavailable', () => {
    let state = settle(applyManifest(fresh(), deploymentManifest('web', { replicas: 4 })).state, 'web', 4);
    state = setImage(state, 'nginx:1.28');
    // maxSurge 25% of 4 = 1, maxUnavailable 25% of 4 = 1: total pods ≤ 5, available ≥ 3.
    for (let i = 0; i < 120; i++) {
      state = advance(state, 1).state;
      const live = pods(state, 'web').filter((p) => !p.metadata.deletionTimestamp);
      expect(live.length).toBeLessThanOrEqual(5);
      const d = deploy(state);
      if ((d.status.updatedReplicas ?? 0) > 0)
        expect(d.status.availableReplicas ?? 0).toBeGreaterThanOrEqual(3);
    }
    state = settle(state, 'web', 4);
    expect(runningPods(state, 'web').every((p) => p.spec.containers[0]!.image === 'nginx:1.28')).toBe(true);
    const rss = ownedReplicaSets(state, deploy(state));
    expect(rss.map((r) => [revisionOf(r), r.spec.replicas])).toEqual([
      [1, 0],
      [2, 4],
    ]);
  });

  test('a rollout to a missing image gets stuck but keeps the old pods serving', () => {
    let state = settle(applyManifest(fresh(), deploymentManifest('web')).state);
    state = setImage(state, 'nginx:9.99-does-not-exist');
    state = advance(state, 60).state;
    const d = deploy(state);
    // Same as fixtures/real/k8s/rollout.txt: READY 3/3, UP-TO-DATE 1, AVAILABLE 3.
    expect([d.status.readyReplicas, d.status.updatedReplicas, d.status.availableReplicas]).toEqual([3, 1, 3]);
    const stuck = pods(state, 'web').find((p) => p.spec.containers[0]!.image.includes('9.99'))!;
    expect(stuck.status.containerStatuses![0]!.state.waiting?.reason).toBe('ImagePullBackOff');
  });

  test('progress deadline exceeded after 600s without progress', () => {
    let state = settle(applyManifest(fresh(), deploymentManifest('web')).state);
    state = setImage(state, 'nginx:9.99-does-not-exist');
    state = advance(state, 620).state;
    const progressing = deploy(state).status.conditions!.find((c) => c.type === 'Progressing')!;
    expect([progressing.status, progressing.reason]).toEqual(['False', 'ProgressDeadlineExceeded']);
  });

  test('rollback re-uses the old ReplicaSet with a new revision number', () => {
    let state = settle(applyManifest(fresh(), deploymentManifest('web')).state);
    state = settle(setImage(state, 'nginx:1.28'));
    state = setImage(state, 'nginx:9.99-does-not-exist');
    state = advance(state, 5).state;
    // `rollout undo` copies revision 2's template back.
    const rs2 = ownedReplicaSets(state, deploy(state)).find((r) => revisionOf(r) === 2)!;
    state = structuredClone(state);
    patchObject(state, 'Deployment', 'web', 'default', (o) => {
      if (o.kind === 'Deployment') {
        const t = structuredClone(rs2.spec.template);
        delete t.metadata.labels!['pod-template-hash'];
        o.spec.template = t;
      }
    });
    state = settle(state);
    const revs = ownedReplicaSets(state, deploy(state))
      .map((r) => [r.metadata.name === rs2.metadata.name ? 'rs2' : 'other', revisionOf(r)] as const)
      .sort((a, b) => a[1] - b[1]);
    // Like fixtures/real/k8s/rollout.txt: history shows 1, 3, 4 (2 became 4).
    expect(revs.map((r) => r[1])).toEqual([1, 3, 4]);
    expect(revs.find((r) => r[0] === 'rs2')![1]).toBe(4);
  });

  test('Recreate strategy stops old pods before starting new ones', () => {
    let state = settle(
      applyManifest(fresh(), deploymentManifest('web', { extra: { strategy: { type: 'Recreate' } } })).state,
    );
    state = setImage(state, 'nginx:1.28');
    let sawMixed = false;
    for (let i = 0; i < 60; i++) {
      state = advance(state, 1).state;
      const images = new Set(pods(state, 'web').map((p) => p.spec.containers[0]!.image));
      if (images.size > 1) sawMixed = true;
    }
    expect(sawMixed).toBe(false);
    settle(state);
  });

  const condition = (state: SimState, type: string) =>
    deploy(state).status.conditions!.find((c) => c.type === type)!;

  test('a Recreate rollout is not Available while no pods run (MaxUnavailable is 0)', () => {
    let state = settle(
      applyManifest(fresh(), deploymentManifest('web', { extra: { strategy: { type: 'Recreate' } } })).state,
    );
    state = setImage(state, 'nginx:1.28');
    let sawUnavailable = false;
    for (let i = 0; i < 30; i++) {
      state = advance(state, 1).state;
      const avail = condition(state, 'Available');
      if ((deploy(state).status.availableReplicas ?? 0) < 3) {
        expect(avail.status).toBe('False');
        sawUnavailable = true;
      }
    }
    expect(sawUnavailable).toBe(true);
  });

  test('a finished rollout keeps NewReplicaSetAvailable when pods go away later', () => {
    let state = settle(applyManifest(fresh(), deploymentManifest('web')).state);
    state = structuredClone(state);
    deleteObject(state, 'Pod', pods(state, 'web')[0]!.metadata.name, 'default', { gracePeriodSeconds: 0 });
    killNode(state, pods(state, 'web').find((p) => !p.metadata.deletionTimestamp)!.spec.nodeName!);
    for (let i = 0; i < 700; i += 50) {
      state = advance(state, 50).state;
      expect([condition(state, 'Progressing').status, condition(state, 'Progressing').reason]).toEqual([
        'True',
        'NewReplicaSetAvailable',
      ]);
    }
  });

  test('with maxSurge 0, the replacement Pod is created in the same settle that deletes an old Pod', () => {
    let state = settle(
      applyManifest(
        fresh(),
        deploymentManifest('web', {
          extra: { strategy: { type: 'RollingUpdate', rollingUpdate: { maxSurge: 0, maxUnavailable: 1 } } },
        }),
      ).state,
    );
    state = setImage(state, 'nginx:1.28');
    settleControllers(state);
    const all = listObjects(state, 'Pod');
    expect(all.filter((p) => p.metadata.deletionTimestamp)).toHaveLength(1);
    expect(all.filter((p) => p.spec.containers[0]?.image === 'nginx:1.28')).toHaveLength(1);
  });

  test('scaling during a stuck rollout is proportional (kubernetes.io Deployment docs example)', () => {
    let state = settle(
      applyManifest(
        fresh(),
        deploymentManifest('web', {
          replicas: 10,
          extra: { strategy: { type: 'RollingUpdate', rollingUpdate: { maxSurge: 3, maxUnavailable: 2 } } },
        }),
      ).state,
      'web',
      10,
    );
    state = setImage(state, 'nginx:9.99-does-not-exist');
    state = advance(state, 30).state;
    const sizes = () =>
      ownedReplicaSets(state, deploy(state))
        .map((rs) => [revisionOf(rs), rs.spec.replicas] as const)
        .sort((a, b) => a[0] - b[0]);
    // The docs: old ReplicaSet scaled down to 8, new one scaled up to 5 (it can't become available).
    expect(sizes()).toEqual([
      [1, 8],
      [2, 5],
    ]);
    state = structuredClone(state);
    patchObject(state, 'Deployment', 'web', 'default', (o) => {
      if (o.kind === 'Deployment') o.spec.replicas = 15;
    });
    state = advance(state, 1).state;
    // 5 more replicas: 3 to the old ReplicaSet and 2 to the new one, as in the docs.
    expect(sizes()).toEqual([
      [1, 11],
      [2, 7],
    ]);
  });

  test('pausing and resuming set the paused conditions', () => {
    let state = settle(applyManifest(fresh(), deploymentManifest('web')).state);
    state = structuredClone(state);
    patchObject(state, 'Deployment', 'web', 'default', (o) => {
      if (o.kind === 'Deployment') o.spec.paused = true;
    });
    state = advance(state, 1).state;
    expect([condition(state, 'Progressing').status, condition(state, 'Progressing').reason]).toEqual([
      'Unknown',
      'DeploymentPaused',
    ]);
    // Changes made while paused start no rollout.
    state = setImage(state, 'nginx:1.28');
    state = advance(state, 5).state;
    expect(ownedReplicaSets(state, deploy(state))).toHaveLength(1);
    state = structuredClone(state);
    patchObject(state, 'Deployment', 'web', 'default', (o) => {
      if (o.kind === 'Deployment') o.spec.paused = false;
    });
    state = settle(state);
    expect(ownedReplicaSets(state, deploy(state))).toHaveLength(2);
    expect(condition(state, 'Progressing').reason).toBe('NewReplicaSetAvailable');
  });

  test('deleting a deployment cascades to ReplicaSets and pods', () => {
    let state = settle(applyManifest(fresh(), deploymentManifest('web')).state);
    state = structuredClone(state);
    deleteObject(state, 'Deployment', 'web', 'default');
    state = advance(state, 1).state;
    expect(listObjects(state, 'ReplicaSet')).toHaveLength(0);
    state = advance(state, 1).state;
    expect(pods(state, 'web').every((p) => p.metadata.deletionTimestamp !== undefined)).toBe(true);
    state = advance(state, 5).state;
    expect(pods(state, 'web')).toHaveLength(0);
  });
});

describe('services', () => {
  test('endpoints list ready pods matching the selector', () => {
    let state = applyManifest(fresh(), deploymentManifest('web')).state;
    state = applyManifest(state, serviceManifest('web')).state;
    const svc = getObject(state, 'Service', 'web')!;
    expect(svc.spec.clusterIP).toMatch(/^10\.96\.\d+\.\d+$/);
    expect(svc.spec.type).toBe('ClusterIP');
    state = settle(state);
    state = advance(state, 1).state;
    const ep = getObject(state, 'Endpoints', 'web')!;
    expect(ep.subsets?.[0]?.addresses?.map((a) => a.targetRef?.name).sort()).toEqual(
      pods(state, 'web')
        .map((p) => p.metadata.name)
        .sort(),
    );
    expect(ep.subsets?.[0]?.ports).toEqual([{ port: 80, protocol: 'TCP' }]);
    const slice = listObjects(state, 'EndpointSlice').find(
      (s) => s.metadata.labels?.['kubernetes.io/service-name'] === 'web',
    )!;
    expect(slice.endpoints).toHaveLength(3);
  });

  test('a NodePort service gets a port in 30000-32767', () => {
    const state = applyManifest(fresh(), serviceManifest('web', { app: 'web' }, { type: 'NodePort' })).state;
    const port = getObject(state, 'Service', 'web')!.spec.ports[0]!.nodePort!;
    expect(port).toBeGreaterThanOrEqual(30000);
    expect(port).toBeLessThanOrEqual(32767);
  });

  test('a service whose selector matches nothing has no endpoints', () => {
    let state = applyManifest(fresh(), deploymentManifest('web')).state;
    state = applyManifest(state, serviceManifest('web', { app: 'wbe' })).state;
    state = settle(state);
    expect(getObject(state, 'Endpoints', 'web')!.subsets).toBeUndefined();
  });
});

describe('node failure', () => {
  test('a healthy kubelet posts node status every 5 minutes; a dead one stops', () => {
    const heartbeat = (s: SimState, node: string) =>
      getObject(s, 'Node', node)!.status.conditions.find((c) => c.type === 'Ready')!.lastHeartbeatTime;
    let state = advance(fresh(), 1).state;
    const first = heartbeat(state, 'node-1');
    expect(state.time - first).toBeLessThan(300);
    state = structuredClone(state);
    killNode(state, 'node-2');
    state = advance(state, 300).state;
    expect(heartbeat(state, 'node-1')).toBeGreaterThan(first);
    expect(heartbeat(state, 'node-2')).toBeLessThanOrEqual(first);
  });

  test('pods on a dead node are evicted after 300s and replaced elsewhere', () => {
    let state = settle(applyManifest(fresh(), deploymentManifest('web', { replicas: 6 })).state, 'web', 6);
    const onNode1 = pods(state, 'web')
      .filter((p) => p.spec.nodeName === 'node-1')
      .map((p) => p.metadata.name);
    expect(onNode1.length).toBeGreaterThan(0);
    state = structuredClone(state);
    killNode(state, 'node-1');
    state = advance(state, 45).state;
    expect(
      getObject(state, 'Node', 'node-1')!.status.conditions.find((c) => c.type === 'Ready')!.status,
    ).toBe('True');
    state = advance(state, 10).state;
    const node = getObject(state, 'Node', 'node-1')!;
    expect(node.status.conditions.find((c) => c.type === 'Ready')).toMatchObject({
      status: 'Unknown',
      reason: 'NodeStatusUnknown',
    });
    expect(node.spec.taints?.map((t) => `${t.key}:${t.effect}`)).toEqual([
      'node.kubernetes.io/unreachable:NoExecute',
      'node.kubernetes.io/unreachable:NoSchedule',
    ]);
    // Pods still exist and still look Running (container ready), but the pod's Ready condition is False.
    for (const name of onNode1) {
      const p = getObject(state, 'Pod', name)!;
      expect(p.status.containerStatuses![0]!.ready).toBe(true);
      expect(p.status.conditions!.find((c) => c.type === 'Ready')!.status).toBe('False');
    }
    // The ReplicaSet doesn't replace them yet.
    expect(pods(state, 'web').length).toBe(6);
    state = advance(state, 300).state;
    for (const name of onNode1)
      expect(getObject(state, 'Pod', name)!.metadata.deletionTimestamp).toBeDefined();
    state = advance(state, 20).state;
    expect(runningPods(state, 'web').filter((p) => p.spec.nodeName !== 'node-1')).toHaveLength(6);
    // Without a kubelet they stay Terminating...
    for (const name of onNode1) expect(getObject(state, 'Pod', name)).toBeDefined();
    // ...until the node comes back.
    state = structuredClone(state);
    restoreNode(state, 'node-1');
    state = advance(state, 5).state;
    for (const name of onNode1) expect(getObject(state, 'Pod', name)).toBeUndefined();
    expect(getObject(state, 'Node', 'node-1')!.spec.taints).toBeUndefined();
  });
});

describe('apply', () => {
  test('created, unchanged, configured', () => {
    const m = deploymentManifest('web');
    let r = applyManifest(fresh(), m);
    expect(r.outcome).toBe('created');
    r = applyManifest(r.state, m);
    expect(r.outcome).toBe('unchanged');
    r = applyManifest(r.state, deploymentManifest('web', { replicas: 4 }));
    expect(r.outcome).toBe('configured');
    expect(deploy(r.state).spec.replicas).toBe(4);
    expect(deploy(r.state).metadata.generation).toBe(2);
  });

  test('a field removed from the manifest is removed from the object', () => {
    const withMin = deploymentManifest('web', { extra: { minReadySeconds: 5 } });
    let r = applyManifest(fresh(), withMin);
    expect(deploy(r.state).spec.minReadySeconds).toBe(5);
    r = applyManifest(r.state, deploymentManifest('web'));
    expect(deploy(r.state).spec.minReadySeconds).toBeUndefined();
  });

  test('re-applying after kubectl scale resets replicas (configured)', () => {
    let state = applyManifest(fresh(), deploymentManifest('web')).state;
    state = structuredClone(state);
    patchObject(state, 'Deployment', 'web', 'default', (o) => {
      if (o.kind === 'Deployment') o.spec.replicas = 5;
    });
    const r = applyManifest(state, deploymentManifest('web'));
    expect(r.outcome).toBe('configured');
    expect(deploy(r.state).spec.replicas).toBe(3);
  });

  test('validation errors use the real wording', () => {
    const expectError = (m: Record<string, unknown>, msg: string) =>
      expect(() => applyManifest(fresh(), m)).toThrow(msg);
    expectError(
      {
        apiVersion: 'v1',
        kind: 'Pod',
        metadata: { name: 'no-image' },
        spec: { containers: [{ name: 'app' }] },
      },
      'The Pod "no-image" is invalid: spec.containers[0].image: Required value',
    );
    const noSel = deploymentManifest('no-selector');
    delete (noSel.spec as { selector?: unknown }).selector;
    expectError(
      noSel,
      'The Deployment "no-selector" is invalid: \n* spec.selector: Required value\n* spec.template.metadata.labels: Invalid value: {"app":"no-selector"}: `selector` does not match template `labels`',
    );
    const mismatch = deploymentManifest('mismatch', { labels: { app: 'api' } });
    mismatch.spec.template.metadata.labels = { app: 'api-server' };
    expectError(
      mismatch,
      'The Deployment "mismatch" is invalid: spec.template.metadata.labels: Invalid value: {"app":"api-server"}: `selector` does not match template `labels`',
    );
    const typo = deploymentManifest('typo') as Record<string, unknown> & { spec: Record<string, unknown> };
    typo.spec.replica = 2;
    expectError(
      typo,
      'Error from server (BadRequest): error when creating "manifest.yaml": Deployment in version "v1" cannot be handled as a Deployment: strict decoding error: unknown field "spec.replica"',
    );
    expectError(
      { apiVersion: 'v1', kind: 'Deployment', metadata: { name: 'web' }, spec: { replicas: 1 } },
      'error: resource mapping not found for name: "web" namespace: "" from "manifest.yaml": no matches for kind "Deployment" in version "v1"\nensure CRDs are installed first',
    );
    const wrongType = deploymentManifest('wt') as { spec: Record<string, unknown> };
    wrongType.spec.replicas = 'three';
    expectError(
      wrongType as Record<string, unknown>,
      'json: cannot unmarshal string into Go struct field DeploymentSpec.spec.replicas of type int32',
    );
  });

  test('a deployment selector cannot change', () => {
    const state = applyManifest(fresh(), deploymentManifest('web')).state;
    expect(() => applyManifest(state, deploymentManifest('web', { labels: { app: 'web-v2' } }))).toThrow(
      'spec.selector: Invalid value: {"matchLabels":{"app":"web-v2"}}: field is immutable',
    );
  });

  test('only some pod fields can change', () => {
    const pod = {
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: { name: 'p' },
      spec: { containers: [{ name: 'a', image: 'nginx:1.27', ports: [{ containerPort: 80 }] }] },
    };
    const state = applyManifest(fresh(), pod).state;
    const changedImage = structuredClone(pod);
    changedImage.spec.containers[0]!.image = 'nginx:1.28';
    expect(applyManifest(state, changedImage).outcome).toBe('configured');
    const changedPort = structuredClone(pod);
    changedPort.spec.containers[0]!.ports = [{ containerPort: 8080 }];
    expect(() => applyManifest(state, changedPort)).toThrow(
      'The Pod "p" is invalid: spec: Forbidden: pod updates may not change fields other than',
    );
  });
});

describe('determinism', () => {
  test('same seed and actions give identical states', () => {
    const run = () => {
      let s = applyManifest(createState({ seed: 42 }), deploymentManifest('web', { replicas: 5 })).state;
      s = applyManifest(s, serviceManifest('web')).state;
      s = advance(s, 30).state;
      s = setImage(s, 'nginx:1.28');
      return advance(s, 60).state;
    };
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });

  test('different seeds give different pod names', () => {
    const names = (seed: number) =>
      pods(
        advance(applyManifest(createState({ seed }), deploymentManifest('web')).state, 3).state,
        'web',
      ).map((p) => p.metadata.name);
    expect(names(1)).not.toEqual(names(2));
  });
});
