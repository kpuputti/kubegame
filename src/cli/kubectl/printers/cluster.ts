import { humanDuration } from '../../../sim/time';
import type { KubeEvent, Node } from '../../../sim/types';
import { age, type TablePrinter } from './types';

export function nodeStatus(n: Node): string {
  const parts: string[] = [];
  const ready = n.status.conditions.find((c) => c.type === 'Ready');
  if (ready) parts.push(ready.status === 'True' ? 'Ready' : 'NotReady');
  else parts.push('Unknown');
  if (n.spec.unschedulable) parts.push('SchedulingDisabled');
  return parts.join(',');
}

export function nodeRoles(n: Node): string {
  const roles = Object.keys(n.metadata.labels ?? {})
    .filter((k) => k.startsWith('node-role.kubernetes.io/'))
    .map((k) => k.slice('node-role.kubernetes.io/'.length))
    .filter(Boolean)
    .sort();
  return roles.length ? roles.join(',') : '<none>';
}

export const nodePrinter: TablePrinter<Node> = {
  headers: ['NAME', 'STATUS', 'ROLES', 'AGE', 'VERSION'],
  wideHeaders: ['INTERNAL-IP', 'EXTERNAL-IP', 'OS-IMAGE', 'KERNEL-VERSION', 'CONTAINER-RUNTIME'],
  row: (n, state) => [
    n.metadata.name,
    nodeStatus(n),
    nodeRoles(n),
    age(state, n.metadata.creationTimestamp),
    n.status.nodeInfo.kubeletVersion,
  ],
  wideRow: (n) => [
    n.status.addresses.find((a) => a.type === 'InternalIP')?.address ?? '<none>',
    '<none>',
    n.status.nodeInfo.osImage,
    // kubectl v1.38 appends the architecture to the kernel version.
    `${n.status.nodeInfo.kernelVersion} (${n.status.nodeInfo.architecture})`,
    n.status.nodeInfo.containerRuntimeVersion,
  ],
};

/**
 * `kubectl get events` shows only the last-seen age (the count is a wide
 * column in real kubectl; `describe` is where "(x3 over 2m)" appears).
 */
export const eventPrinter: TablePrinter<KubeEvent> = {
  headers: ['LAST SEEN', 'TYPE', 'REASON', 'OBJECT', 'MESSAGE'],
  wideHeaders: [],
  row: (e, state) => [
    humanDuration(state.time - e.lastTimestamp),
    e.type,
    e.reason,
    `${e.involvedObject.kind.toLowerCase()}/${e.involvedObject.name}`,
    e.message,
  ],
  wideRow: () => [],
};
