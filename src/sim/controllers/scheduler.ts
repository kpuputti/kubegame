// The scheduler: binds unscheduled pods to nodes. Filters nodes (ready,
// taints, nodeSelector, resources, pod count), scores them (spread pods of
// the same owner, then least loaded) and breaks ties with the seeded RNG.

import { recordEvent, refOf } from '../events';
import { allPods, isTerminating, parseCpu, parseMemory, podRequests, setCondition } from '../kinds/pod';
import { nextInt } from '../rng';
import { listObjects, putObject } from '../store';
import type { KubeEvent, Node, Pod, SimState, Taint, Toleration } from '../types';

/** podMaxInUnschedulablePodsDuration: unschedulable pods are retried at least this often. */
const UNSCHEDULABLE_RETRY_SECONDS = 300;

type FilterResult = { ok: true } | { ok: false; reasons: string[]; preemptionHelps: boolean };

function tolerates(tolerations: Toleration[] | undefined, taint: Taint): boolean {
  return (tolerations ?? []).some((t) => {
    if (t.effect && t.effect !== taint.effect) return false;
    if (t.operator === 'Exists') return !t.key || t.key === taint.key;
    return t.key === taint.key && (t.value ?? '') === (taint.value ?? '');
  });
}

export function filterNode(
  _state: SimState,
  pod: Pod,
  node: Node,
  podsByNode: Map<string, Pod[]>,
): FilterResult {
  if (node.spec.unschedulable) {
    return { ok: false, reasons: ['node(s) were unschedulable'], preemptionHelps: false };
  }
  const blocking = (node.spec.taints ?? []).filter(
    (t) => (t.effect === 'NoSchedule' || t.effect === 'NoExecute') && !tolerates(pod.spec.tolerations, t),
  );
  if (blocking.length > 0)
    return { ok: false, reasons: ['node(s) had untolerated taint(s)'], preemptionHelps: false };
  for (const [k, v] of Object.entries(pod.spec.nodeSelector ?? {})) {
    if (node.metadata.labels?.[k] !== v) {
      return {
        ok: false,
        reasons: ["node(s) didn't match Pod's node affinity/selector"],
        preemptionHelps: false,
      };
    }
  }
  const onNode = podsByNode.get(node.metadata.name) ?? [];
  // NodeResourcesFit keeps every failure reason ("Too many pods", "Insufficient cpu", ...).
  const fit: string[] = [];
  if (onNode.length + 1 > Number(node.status.allocatable.pods)) fit.push('Too many pods');
  const req = podRequests(pod);
  let usedCpu = 0;
  let usedMem = 0;
  for (const p of onNode) {
    const r = podRequests(p);
    usedCpu += r.cpu;
    usedMem += r.memory;
  }
  if (req.cpu > 0 && usedCpu + req.cpu > parseCpu(node.status.allocatable.cpu)) fit.push('Insufficient cpu');
  if (req.memory > 0 && usedMem + req.memory > parseMemory(node.status.allocatable.memory)) {
    fit.push('Insufficient memory');
  }
  return fit.length ? { ok: false, reasons: fit, preemptionHelps: true } : { ok: true };
}

/** Lower is better: spread replicas of the same owner, then prefer emptier nodes. */
function score(pod: Pod, onNode: Pod[]): number {
  const owner = pod.metadata.ownerReferences?.[0]?.uid;
  const siblings = owner ? onNode.filter((p) => p.metadata.ownerReferences?.[0]?.uid === owner).length : 0;
  return siblings * 1000 + onNode.length;
}

function countReasons(reasons: string[]): string {
  const counts = new Map<string, number>();
  for (const r of reasons) counts.set(r, (counts.get(r) ?? 0) + 1);
  return [...counts.entries()]
    .map(([r, n]) => `${n} ${r}`)
    .sort()
    .join(', ');
}

/** The real FailedScheduling message (see fixtures/real/k8s/describe-pod-pending.txt). */
export function failedSchedulingMessage(total: number, failures: FilterResult[]): string {
  const fails = failures.filter((f): f is Extract<FilterResult, { ok: false }> => !f.ok);
  const nodesPart = `0/${total} nodes are available: ${countReasons(fails.flatMap((f) => f.reasons))}.`;
  const preemption = countReasons(
    fails.map((f) =>
      f.preemptionHelps
        ? 'No preemption victims found for incoming pod'
        : 'Preemption is not helpful for scheduling',
    ),
  );
  if (total === 0) return 'no nodes available to schedule pods';
  return `${nodesPart} preemption: 0/${total} nodes are available: ${preemption}.`;
}

export function runScheduler(state: SimState): void {
  const nodes = listObjects(state, 'Node');
  const pods = allPods(state);
  const podsByNode = new Map<string, Pod[]>();
  for (const p of pods) {
    if (!p.spec.nodeName) continue;
    if (p.status.phase === 'Succeeded' || p.status.phase === 'Failed') continue;
    const list = podsByNode.get(p.spec.nodeName) ?? [];
    list.push(p);
    podsByNode.set(p.spec.nodeName, list);
  }

  const pending = pods
    .filter(
      (p) =>
        !p.spec.nodeName &&
        !isTerminating(p) &&
        (p.spec.schedulerName ?? 'default-scheduler') === 'default-scheduler',
    )
    .sort(
      (a, b) =>
        a.metadata.creationTimestamp - b.metadata.creationTimestamp ||
        a.metadata.name.localeCompare(b.metadata.name),
    );

  for (const pod of pending) {
    const results = nodes.map((n) => ({ node: n, result: filterNode(state, pod, n, podsByNode) }));
    const feasible = results.filter((r) => r.result.ok).map((r) => r.node);
    const ref = refOf(pod);
    if (feasible.length === 0) {
      const message = failedSchedulingMessage(
        nodes.length,
        results.map((r) => r.result),
      );
      const changed = setCondition(pod, 'PodScheduled', 'False', state.time, {
        reason: 'Unschedulable',
        message,
      });
      if (changed) putObject(state, pod);
      // The real scheduler parks an unschedulable pod until the cluster changes,
      // or for at most 5 minutes, so the same failure is reported again only then.
      const last = Object.values(state.objects).find(
        (o): o is KubeEvent =>
          o.kind === 'Event' &&
          o.reason === 'FailedScheduling' &&
          o.involvedObject.uid === pod.metadata.uid &&
          o.message === message,
      );
      if (!last || state.time - last.lastTimestamp >= UNSCHEDULABLE_RETRY_SECONDS) {
        recordEvent(state, {
          component: 'scheduler',
          object: ref,
          reason: 'FailedScheduling',
          type: 'Warning',
          message,
          explain: `Scheduler: no node fits pod ${pod.metadata.name}. ${message.split(' preemption:')[0]}`,
        });
      }
      continue;
    }
    let bestScore = Number.POSITIVE_INFINITY;
    const ties: Node[] = [];
    for (const n of feasible) {
      const s = score(pod, podsByNode.get(n.metadata.name) ?? []);
      if (s < bestScore) {
        bestScore = s;
        ties.length = 0;
        ties.push(n);
      } else if (s === bestScore) ties.push(n);
    }
    const best = ties.length > 1 ? ties[nextInt(state.rng, ties.length)]! : ties[0]!;
    pod.spec.nodeName = best.metadata.name;
    setCondition(pod, 'PodScheduled', 'True', state.time);
    putObject(state, pod);
    const list = podsByNode.get(best.metadata.name) ?? [];
    list.push(pod);
    podsByNode.set(best.metadata.name, list);
    const why =
      ties.length > 1
        ? `${ties.length} nodes tied, picked ${best.metadata.name} at random`
        : `${best.metadata.name} had the fewest pods`;
    recordEvent(state, {
      component: 'scheduler',
      object: ref,
      reason: 'Scheduled',
      message: `Successfully assigned ${pod.metadata.namespace ?? 'default'}/${pod.metadata.name} to ${best.metadata.name}`,
      explain: `Scheduler: pod ${pod.metadata.name} → ${best.metadata.name} (${feasible.length}/${nodes.length} nodes fit; ${why})`,
      host: best.metadata.name,
    });
  }
}
