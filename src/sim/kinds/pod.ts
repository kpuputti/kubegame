// Pod helpers: API-server defaulting and status predicates shared by
// controllers, the kubelet and printers.

import type { Container, Pod, PodCondition, PodSpec, SimState } from '../types';

/** Apply the defaults the API server fills in on create (visible in `-o yaml`). */
export function defaultPodSpec(spec: PodSpec): PodSpec {
  const out: PodSpec = { ...spec, containers: spec.containers.map(defaultContainer) };
  out.restartPolicy ??= 'Always';
  out.terminationGracePeriodSeconds ??= 30;
  out.dnsPolicy ??= 'ClusterFirst';
  out.schedulerName ??= 'default-scheduler';
  out.serviceAccountName ??= 'default';
  out.securityContext ??= {};
  out.enableServiceLinks ??= true;
  out.preemptionPolicy ??= 'PreemptLowerPriority';
  out.priority ??= 0;
  // DefaultTolerationSeconds admission plugin.
  const tolerations = [...(out.tolerations ?? [])];
  for (const key of ['node.kubernetes.io/not-ready', 'node.kubernetes.io/unreachable']) {
    if (!tolerations.some((t) => t.key === key)) {
      tolerations.push({ effect: 'NoExecute', key, operator: 'Exists', tolerationSeconds: 300 });
    }
  }
  out.tolerations = tolerations;
  return out;
}

export function defaultContainer(c: Container): Container {
  const out: Container = { ...c };
  if (!out.imagePullPolicy) {
    const tag = c.image.includes('@') ? 'digest' : (c.image.split('/').pop()!.split(':')[1] ?? 'latest');
    out.imagePullPolicy = tag === 'latest' ? 'Always' : 'IfNotPresent';
  }
  out.resources ??= {};
  out.terminationMessagePath ??= '/dev/termination-log';
  out.terminationMessagePolicy ??= 'File';
  if (out.ports) out.ports = out.ports.map((p) => ({ protocol: 'TCP' as const, ...p }));
  return out;
}

export function isTerminating(pod: Pod): boolean {
  return pod.metadata.deletionTimestamp !== undefined;
}

/** Counts towards a ReplicaSet's replicas: not finished and not being deleted. */
export function isPodActive(pod: Pod): boolean {
  return !isTerminating(pod) && pod.status.phase !== 'Succeeded' && pod.status.phase !== 'Failed';
}

export function getCondition(pod: Pod, type: PodCondition['type']): PodCondition | undefined {
  return pod.status.conditions?.find((c) => c.type === type);
}

export function isPodReady(pod: Pod): boolean {
  return getCondition(pod, 'Ready')?.status === 'True';
}

/** Ready for at least minReadySeconds (Deployments/ReplicaSets "available"). */
export function isPodAvailable(pod: Pod, minReadySeconds: number, now: number): boolean {
  const ready = getCondition(pod, 'Ready');
  if (!ready || ready.status !== 'True') return false;
  return minReadySeconds <= 0 || now - ready.lastTransitionTime >= minReadySeconds;
}

export function setCondition(
  pod: Pod,
  type: PodCondition['type'],
  status: PodCondition['status'],
  now: number,
  extra: { reason?: string; message?: string } = {},
): boolean {
  pod.status.conditions ??= [];
  const existing = pod.status.conditions.find((c) => c.type === type);
  if (existing) {
    const changed = existing.status !== status || existing.reason !== extra.reason;
    if (existing.status !== status) existing.lastTransitionTime = now;
    existing.status = status;
    if (extra.reason) existing.reason = extra.reason;
    else delete existing.reason;
    if (extra.message) existing.message = extra.message;
    else delete existing.message;
    return changed;
  }
  pod.status.conditions.push({ type, status, lastTransitionTime: now, ...extra });
  const order: PodCondition['type'][] = [
    'PodReadyToStartContainers',
    'Initialized',
    'Ready',
    'ContainersReady',
    'PodScheduled',
  ];
  pod.status.conditions.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  return true;
}

export function podsOnNode(state: SimState, nodeName: string): Pod[] {
  return Object.values(state.objects).filter(
    (o): o is Pod => o.kind === 'Pod' && o.spec.nodeName === nodeName,
  );
}

export function allPods(state: SimState): Pod[] {
  return Object.values(state.objects).filter((o): o is Pod => o.kind === 'Pod');
}

/** Parse a CPU quantity ("500m", "1", "0.5") to millicores. */
export function parseCpu(q: string | undefined): number {
  if (!q) return 0;
  if (q.endsWith('m')) return Number.parseFloat(q);
  return Math.round(Number.parseFloat(q) * 1000);
}

/** Parse a memory quantity ("128Mi", "1Gi", "512M", "1048576", "8388608Ki") to bytes. */
export function parseMemory(q: string | undefined): number {
  if (!q) return 0;
  const m = q.match(/^([\d.]+)\s*(Ki|Mi|Gi|Ti|K|M|G|T|k)?$/);
  if (!m) return Number.NaN;
  const n = Number.parseFloat(m[1]!);
  const mult: Record<string, number> = {
    Ki: 1024,
    Mi: 1024 ** 2,
    Gi: 1024 ** 3,
    Ti: 1024 ** 4,
    k: 1000,
    K: 1000,
    M: 1000 ** 2,
    G: 1000 ** 3,
    T: 1000 ** 4,
  };
  return n * (m[2] ? mult[m[2]]! : 1);
}

export function podRequests(pod: Pod): { cpu: number; memory: number } {
  let cpu = 0;
  let memory = 0;
  for (const c of pod.spec.containers) {
    cpu += parseCpu(c.resources?.requests?.cpu);
    memory += parseMemory(c.resources?.requests?.memory);
  }
  return { cpu, memory };
}

/** BestEffort / Burstable / Guaranteed, from requests and limits. */
export function qosClass(spec: PodSpec): 'BestEffort' | 'Burstable' | 'Guaranteed' {
  const cs = spec.containers;
  const any = cs.some((c) => c.resources?.requests || c.resources?.limits);
  if (!any) return 'BestEffort';
  const guaranteed = cs.every(
    (c) =>
      c.resources?.limits?.cpu &&
      c.resources.limits.memory &&
      (c.resources.requests?.cpu ?? c.resources.limits.cpu) === c.resources.limits.cpu &&
      (c.resources.requests?.memory ?? c.resources.limits.memory) === c.resources.limits.memory,
  );
  return guaranteed ? 'Guaranteed' : 'Burstable';
}
