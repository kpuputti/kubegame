// Regression tests for behaviours checked against upstream Kubernetes in the
// M2 simulator review (docs/reviews/sim.md).

import { describe, expect, test } from 'vitest';
import { deleteObject, patchObject } from './api/objects';
import { deletionRank } from './controllers/replicaset';
import { failedSchedulingMessage } from './controllers/scheduler';
import { eventsFor } from './events';
import { behaviourFor, expandEnvRefs } from './images';
import { killNode } from './faults';
import { routeRequest } from './routing';
import { createState } from './state';
import { getObject, listObjects } from './store';
import { applyManifest, deploymentManifest, podManifest, runningPods, serviceManifest } from './testing';
import { advance, advanceUntil } from './tick';
import type { Pod, SimState } from './types';

const fresh = () => createState({ seed: 'review' });

function running(state: SimState, prefix: string, n: number): SimState {
  const r = advanceUntil(state, (s) => runningPods(s, prefix).length === n, 120);
  expect(r.reached).toBe(true);
  return advance(r.state, 1).state;
}

describe('container commands', () => {
  test('command/args override the nginx image default', () => {
    let state = applyManifest(
      fresh(),
      podManifest('sleepy', {
        image: 'nginx:1.27',
        command: ['sh', '-c', 'echo "not serving"; sleep infinity'],
      }),
    ).state;
    state = applyManifest(state, serviceManifest('sleepy')).state;
    state = running(state, 'sleepy', 1);
    const uid = getObject(state, 'Pod', 'sleepy')!.metadata.uid;
    expect(state.podRuntime[uid]!.containers.app!.logs).toEqual(['not serving']);
    expect(routeRequest(state, 'sleepy')).toMatchObject({ ok: false, reason: 'connection-refused' });
  });

  test('an explicit nginx command still runs the server', () => {
    const b = behaviourFor(fresh(), {
      name: 'web',
      image: 'nginx:1.27',
      command: ['nginx', '-g', 'daemon off;'],
    });
    expect(b.listensOn).toEqual([80]);
  });

  test('$(VAR) in args is expanded from env; $$ escapes', () => {
    const env = [{ name: 'GREETING', value: 'hello' }];
    expect(expandEnvRefs('$(GREETING) world', env)).toBe('hello world');
    expect(expandEnvRefs('$$(GREETING)', env)).toBe('$(GREETING)');
    expect(expandEnvRefs('$(MISSING)', env)).toBe('$(MISSING)');
    const b = behaviourFor(fresh(), {
      name: 'c',
      image: 'busybox:1.37',
      command: ['sh', '-c', 'echo $(GREETING)'],
      env,
    });
    expect(b.startupLogs).toEqual(['hello']);
  });
});

describe('scheduler', () => {
  test('FailedScheduling lists every resource a node lacks', () => {
    const msg = failedSchedulingMessage(3, [
      { ok: false, reasons: ['Insufficient cpu', 'Insufficient memory'], preemptionHelps: true },
      { ok: false, reasons: ['Insufficient cpu', 'Insufficient memory'], preemptionHelps: true },
      { ok: false, reasons: ['Insufficient cpu', 'Insufficient memory'], preemptionHelps: true },
    ]);
    expect(msg).toBe(
      '0/3 nodes are available: 3 Insufficient cpu, 3 Insufficient memory. preemption: 0/3 nodes are available: 3 No preemption victims found for incoming pod.',
    );
  });
});

describe('endpoints', () => {
  test('a named targetPort no pod defines leaves the Service without endpoints', () => {
    let state = applyManifest(fresh(), deploymentManifest('web', { replicas: 2 })).state;
    state = applyManifest(
      state,
      serviceManifest('web', { app: 'web' }, { ports: [{ port: 80, targetPort: 'htpp' }] }),
    ).state;
    state = running(state, 'web', 2);
    const ep = getObject(state, 'Endpoints', 'web')!;
    expect(ep.subsets).toBeUndefined();
    const slice = listObjects(state, 'EndpointSlice').find((s) => s.metadata.name.startsWith('web-'))!;
    expect(slice.ports).toEqual([]);
    expect(slice.endpoints).toHaveLength(2);
  });

  test('a Service that selects no pods gets a placeholder slice with no ports and no endpoints', () => {
    const state = advance(
      applyManifest(fresh(), serviceManifest('lonely', { app: 'nobody' })).state,
      1,
    ).state;
    const slice = listObjects(state, 'EndpointSlice').find((s) => s.metadata.name.startsWith('lonely-'))!;
    expect(slice.ports).toEqual([]);
    expect(slice.endpoints).toEqual([]);
  });

  test('EndpointSlices keep terminating pods, marked terminating; Endpoints drop them', () => {
    let state = applyManifest(
      fresh(),
      podManifest('slow', { image: 'busybox:1.37', command: ['sleep', '3600'] }, {}, { app: 'slow' }),
    ).state;
    state = applyManifest(state, serviceManifest('slow')).state;
    state = running(state, 'slow', 1);
    state = structuredClone(state);
    deleteObject(state, 'Pod', 'slow', 'default');
    state = advance(state, 2).state;
    expect(getObject(state, 'Pod', 'slow')?.metadata.deletionTimestamp).toBeDefined();
    expect(getObject(state, 'Endpoints', 'slow')!.subsets).toBeUndefined();
    const slice = listObjects(state, 'EndpointSlice').find((s) => s.metadata.name.startsWith('slow-'))!;
    expect(slice.endpoints[0]!.conditions).toMatchObject({ ready: false, terminating: true });
  });
});

describe('replica set scale-down ranking', () => {
  const pod = (name: string, node: string, extra: Partial<Pod['status']> = {}, created = 0): Pod => ({
    apiVersion: 'v1',
    kind: 'Pod',
    metadata: {
      name,
      namespace: 'default',
      uid: `uid-${name}`,
      resourceVersion: '1',
      creationTimestamp: created,
    },
    spec: { containers: [{ name: 'app', image: 'nginx:1.27' }], nodeName: node },
    status: {
      phase: 'Running',
      conditions: [{ type: 'Ready', status: 'True', lastTransitionTime: created + 5 }],
      ...extra,
    },
  });

  test('a pod sharing its node with more siblings goes first', () => {
    const a = pod('a', 'node-1');
    const b = pod('b', 'node-1');
    const c = pod('c', 'node-2');
    const ranked = deletionRank([c, a, b], 1000).map((p) => p.metadata.name);
    expect(ranked.slice(0, 2).sort()).toEqual(['a', 'b']);
    expect(ranked[2]).toBe('c');
  });

  test('pods ready much more recently go first; similar ages count as equal', () => {
    const old = pod('old', 'node-1', {}, 0);
    const young = pod('young', 'node-2', {}, 990);
    expect(deletionRank([old, young], 1000).map((p) => p.metadata.name)).toEqual(['young', 'old']);
  });

  test('pod-deletion-cost: lower cost goes first', () => {
    const cheap = pod('cheap', 'node-1');
    const dear = pod('dear', 'node-2');
    dear.metadata.annotations = { 'controller.kubernetes.io/pod-deletion-cost': '100' };
    expect(deletionRank([dear, cheap], 1000)[0]!.metadata.name).toBe('cheap');
  });
});

describe('validation', () => {
  test('Recreate with rollingUpdate is forbidden', () => {
    expect(() =>
      applyManifest(
        fresh(),
        deploymentManifest('web', {
          extra: { strategy: { type: 'Recreate', rollingUpdate: { maxSurge: 1 } } },
        }),
      ),
    ).toThrow(
      "spec.strategy.rollingUpdate: Forbidden: may not be specified when strategy `type` is 'Recreate'",
    );
  });
});

describe('events', () => {
  test('adopting an orphan pod records no Kubernetes Event, only a reasoning-log entry', () => {
    let state = applyManifest(fresh(), podManifest('orphan', {}, {}, { app: 'web' })).state;
    state = applyManifest(state, deploymentManifest('web', { replicas: 1 })).state;
    state = advance(state, 3).state;
    const rsName = listObjects(state, 'ReplicaSet')[0]!.metadata.name;
    expect(eventsFor(state, { kind: 'ReplicaSet', name: rsName }).some((e) => e.reason === 'Adopted')).toBe(
      false,
    );
  });

  test('taint-based eviction is recorded by taint-eviction-controller', () => {
    let state = applyManifest(fresh(), podManifest('victim')).state;
    state = running(state, 'victim', 1);
    state = structuredClone(state);
    killNode(state, getObject(state, 'Pod', 'victim')!.spec.nodeName!);
    state = advance(state, 400).state;
    const ev = listObjects(state, 'Event', 'all').find((e) => e.reason === 'TaintManagerEviction');
    expect(ev?.source.component).toBe('taint-eviction-controller');
  });
});

describe('patches keep working after review fixes', () => {
  test('scaling a finished Deployment goes through the scaling path', () => {
    let state = applyManifest(fresh(), deploymentManifest('web', { replicas: 2 })).state;
    state = running(state, 'web', 2);
    state = structuredClone(state);
    patchObject(state, 'Deployment', 'web', 'default', (o) => {
      if (o.kind === 'Deployment') o.spec.replicas = 4;
    });
    state = running(state, 'web', 4);
    const rs = listObjects(state, 'ReplicaSet')[0]!;
    expect(rs.metadata.annotations?.['deployment.kubernetes.io/desired-replicas']).toBe('4');
    expect(rs.metadata.annotations?.['deployment.kubernetes.io/max-replicas']).toBe('5');
  });
});
