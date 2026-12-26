// Fault injection for puzzles: kill/restore nodes, crash containers.
// Each mutates a draft state and logs what happened.

import { logSim, recordEvent } from './events';
import { getObject } from './store';
import type { SimState } from './types';

export function killNode(state: SimState, nodeName: string): boolean {
  const rt = state.nodeRuntime[nodeName];
  if (!rt || !rt.up) return false;
  rt.up = false;
  logSim(state, {
    component: 'kubelet',
    reason: 'NodeDown',
    type: 'Warning',
    node: nodeName,
    object: { kind: 'Node', name: nodeName },
    message: `Node ${nodeName} lost power: its kubelet stops sending heartbeats and its containers are unreachable`,
  });
  return true;
}

export function restoreNode(state: SimState, nodeName: string): boolean {
  const rt = state.nodeRuntime[nodeName];
  if (!rt || rt.up) return false;
  rt.up = true;
  logSim(state, {
    component: 'kubelet',
    reason: 'NodeUp',
    node: nodeName,
    object: { kind: 'Node', name: nodeName },
    message: `Node ${nodeName} is back online`,
  });
  // The kubelet starts again and reports the node's conditions, as on a real
  // node that boots (fixtures/real/notes/node-return-events.txt). NodeReady
  // follows from the node lifecycle step once it posts status.
  const object = { kind: 'Node', name: nodeName, uid: nodeName };
  const kubelet = (reason: string, message: string) =>
    recordEvent(state, { component: 'kubelet', object, reason, message, host: nodeName, fresh: true });
  kubelet('Starting', 'Starting kubelet.');
  kubelet('NodeAllocatableEnforced', 'Updated Node Allocatable limit across pods');
  for (const r of ['NodeHasSufficientMemory', 'NodeHasNoDiskPressure', 'NodeHasSufficientPID']) {
    kubelet(r, `Node ${nodeName} status is now: ${r}`);
  }
  recordEvent(state, {
    component: 'kube-proxy',
    object,
    reason: 'Starting',
    message: '',
    host: nodeName,
    fresh: true,
  });
  return true;
}

/** Make the running container in a pod exit with `exitCode` on the next tick. */
export function crashContainer(
  state: SimState,
  podName: string,
  opts: { container?: string; exitCode?: number; message?: string; namespace?: string } = {},
): boolean {
  const pod = getObject(state, 'Pod', podName, opts.namespace ?? 'default');
  if (!pod) return false;
  const name = opts.container ?? pod.spec.containers[0]!.name;
  const rt = state.podRuntime[pod.metadata.uid];
  if (!rt?.containers[name]) return false;
  rt.containers[name].injectedCrash = {
    exitCode: opts.exitCode ?? 1,
    ...(opts.message ? { message: opts.message } : {}),
  };
  logSim(state, {
    component: 'kubelet',
    reason: 'InjectedCrash',
    type: 'Warning',
    object: {
      kind: 'Pod',
      name: podName,
      namespace: pod.metadata.namespace ?? 'default',
      uid: pod.metadata.uid,
    },
    message: `The process in ${podName}/${name} is about to crash (exit code ${opts.exitCode ?? 1})`,
  });
  return true;
}
