// ReplicaSet controller: keeps the number of matching pods equal to
// spec.replicas, adopting orphans and creating/deleting pods as needed.

import { logSim, recordEvent, refOf } from '../events';
import { defaultPodSpec, isPodActive, isPodAvailable, isPodReady, isTerminating } from '../kinds/pod';
import { randomSuffix, randomUid } from '../names';
import { matchesSelector } from '../selectors';
import { listObjects, putObject, removeObject } from '../store';
import type { OwnerReference, Pod, ReplicaSet, SimState } from '../types';

export function controllerRef(
  owner: ReplicaSet | { apiVersion: string; kind: string; metadata: { name: string; uid: string } },
): OwnerReference {
  return {
    apiVersion: owner.apiVersion,
    kind: owner.kind,
    name: owner.metadata.name,
    uid: owner.metadata.uid,
    controller: true,
    blockOwnerDeletion: true,
  };
}

export function controllerOf(obj: {
  metadata: { ownerReferences?: OwnerReference[] };
}): OwnerReference | undefined {
  return obj.metadata.ownerReferences?.find((r) => r.controller);
}

/** Create a pod from a ReplicaSet's template (what the RS controller POSTs). */
export function podFromTemplate(state: SimState, rs: ReplicaSet): Pod {
  let name: string;
  do {
    name = `${rs.metadata.name}-${randomSuffix(state.rng)}`;
  } while (state.objects[`Pod/${rs.metadata.namespace ?? 'default'}/${name}`]);
  const tmpl = structuredClone(rs.spec.template);
  return {
    apiVersion: 'v1',
    kind: 'Pod',
    metadata: {
      name,
      generateName: `${rs.metadata.name}-`,
      namespace: rs.metadata.namespace ?? 'default',
      uid: randomUid(state.rng),
      resourceVersion: '0',
      generation: 1,
      creationTimestamp: state.time,
      labels: { ...tmpl.metadata.labels },
      ...(tmpl.metadata.annotations ? { annotations: { ...tmpl.metadata.annotations } } : {}),
      ownerReferences: [controllerRef(rs)],
    },
    spec: defaultPodSpec(tmpl.spec),
    status: { phase: 'Pending', qosClass: 'BestEffort' },
  };
}

const DELETION_COST = 'controller.kubernetes.io/pod-deletion-cost';

/** When the pod's Ready condition last became True (undefined if not ready). */
function readyTime(p: Pod): number | undefined {
  const c = p.status.conditions?.find((x) => x.type === 'Ready' && x.status === 'True');
  return c?.lastTransitionTime;
}

/**
 * logarithmicRankDiff: compare how long ago two times were in powers of two (of
 * nanoseconds, like Go's time.Duration), so pods of similar age count as equal.
 */
function logRankDiff(t1: number, t2: number, now: number): number {
  const rank = (t: number) => {
    const d = (now - t) * 1e9;
    return d > 0 ? Math.floor(Math.log2(d)) : -1;
  };
  return rank(t1) - rank(t2);
}

/**
 * Rank pods for deletion, earliest = deleted first: ActivePodsWithRanks.Less in
 * pkg/controller/controller_utils.go (with LogarithmicScaleDown, on by default).
 * `related` are all pods of the same owner (all ReplicaSets of a Deployment); a pod
 * sharing its node with more of them goes first.
 */
export function deletionRank(pods: Pod[], now: number, related: Pod[] = pods): Pod[] {
  const phaseRank = (p: Pod) => (p.status.phase === 'Pending' ? 0 : p.status.phase === 'Unknown' ? 1 : 2);
  const onNode = new Map<string, number>();
  for (const p of related) {
    if (p.spec.nodeName && isPodActive(p))
      onNode.set(p.spec.nodeName, (onNode.get(p.spec.nodeName) ?? 0) + 1);
  }
  const doubledUp = (p: Pod) => (p.spec.nodeName ? (onNode.get(p.spec.nodeName) ?? 0) : 0);
  const cost = (p: Pod) => Number(p.metadata.annotations?.[DELETION_COST] ?? 0) || 0;
  const restarts = (p: Pod) => Math.max(0, ...(p.status.containerStatuses ?? []).map((c) => c.restartCount));
  const byUid = (a: Pod, b: Pod) =>
    a.metadata.uid < b.metadata.uid ? -1 : a.metadata.uid > b.metadata.uid ? 1 : 0;
  return [...pods].sort((a, b) => {
    // 1. Unassigned before assigned.
    const ua = a.spec.nodeName ? 1 : 0;
    const ub = b.spec.nodeName ? 1 : 0;
    if (ua !== ub) return ua - ub;
    // 2. Pending < Unknown < Running.
    if (phaseRank(a) !== phaseRank(b)) return phaseRank(a) - phaseRank(b);
    // 3. Not ready before ready.
    const ra = isPodReady(a) ? 1 : 0;
    const rb = isPodReady(b) ? 1 : 0;
    if (ra !== rb) return ra - rb;
    // 4. Lower pod-deletion-cost first.
    if (cost(a) !== cost(b)) return cost(a) - cost(b);
    // 5. Doubled up: more pods of the same owner on the node first.
    if (doubledUp(a) !== doubledUp(b)) return doubledUp(b) - doubledUp(a);
    // 6. Both ready: ready more recently first (in log2 buckets; ties by UID).
    const ta = readyTime(a);
    const tb = readyTime(b);
    if (ra && rb && ta !== undefined && tb !== undefined && ta !== tb) {
      const diff = logRankDiff(ta, tb, now);
      return diff !== 0 ? diff : byUid(a, b);
    }
    // 7. More restarts first.
    if (restarts(a) !== restarts(b)) return restarts(b) - restarts(a);
    // 8. Newer before older (in log2 buckets; ties by UID).
    const ca = a.metadata.creationTimestamp;
    const cb = b.metadata.creationTimestamp;
    if (ca !== cb) {
      const diff = logRankDiff(ca, cb, now);
      return diff !== 0 ? diff : byUid(a, b);
    }
    return 0;
  });
}

/** Pods owned by (or adoptable by) this ReplicaSet. Adopts matching orphans. */
export function claimPods(state: SimState, rs: ReplicaSet): Pod[] {
  const pods = listObjects(state, 'Pod', rs.metadata.namespace ?? 'default');
  const owned: Pod[] = [];
  for (const pod of pods) {
    const ref = controllerOf(pod);
    if (ref) {
      if (ref.uid === rs.metadata.uid) {
        if (matchesSelector(pod.metadata.labels, rs.spec.selector)) owned.push(pod);
        else if (!isTerminating(pod)) {
          // Labels changed so it no longer matches: release it (orphan).
          pod.metadata.ownerReferences = pod.metadata.ownerReferences!.filter(
            (r) => r.uid !== rs.metadata.uid,
          );
          if (pod.metadata.ownerReferences.length === 0) delete pod.metadata.ownerReferences;
          putObject(state, pod);
          // The real controller only logs this (no Event), so it goes to the reasoning log.
          logSim(state, {
            component: 'replicaset-controller',
            object: refOf(rs),
            reason: 'Released',
            message: `ReplicaSet ${rs.metadata.name}: pod ${pod.metadata.name} no longer matches selector, releasing it`,
          });
        }
      }
      continue;
    }
    if (
      !isTerminating(pod) &&
      matchesSelector(pod.metadata.labels, rs.spec.selector) &&
      !rs.metadata.deletionTimestamp
    ) {
      pod.metadata.ownerReferences = [...(pod.metadata.ownerReferences ?? []), controllerRef(rs)];
      putObject(state, pod);
      owned.push(pod);
      logSim(state, {
        component: 'replicaset-controller',
        object: refOf(rs),
        reason: 'Adopted',
        message: `ReplicaSet ${rs.metadata.name}: orphan pod ${pod.metadata.name} matches my selector, adopting it`,
      });
    }
  }
  return owned;
}

export function runReplicaSetController(state: SimState): void {
  for (const rs of listObjects(state, 'ReplicaSet', 'all')) {
    if (rs.metadata.deletionTimestamp) continue;
    const pods = claimPods(state, rs);
    const active = pods.filter(isPodActive);
    const desired = rs.spec.replicas ?? 1;
    const diff = desired - active.length;
    const label = `ReplicaSet ${rs.metadata.name}`;

    if (diff > 0) {
      const created: string[] = [];
      for (let i = 0; i < diff; i++) {
        const pod = podFromTemplate(state, rs);
        putObject(state, pod);
        created.push(pod.metadata.name);
        recordEvent(state, {
          component: 'replicaset-controller',
          object: refOf(rs),
          reason: 'SuccessfulCreate',
          message: `Created pod: ${pod.metadata.name}`,
          explain: `${label}: ${active.length + i}/${desired} pods, creating ${pod.metadata.name}`,
        });
      }
    } else if (diff < 0) {
      const victims = deletionRank(active, state.time, relatedPods(state, rs)).slice(0, -diff);
      victims.forEach((pod, i) => {
        markPodForDeletion(state, pod);
        recordEvent(state, {
          component: 'replicaset-controller',
          object: refOf(rs),
          reason: 'SuccessfulDelete',
          message: `Deleted pod: ${pod.metadata.name}`,
          explain: `${label}: ${active.length - i}/${desired} pods, deleting ${pod.metadata.name}`,
        });
      });
    }

    // Status.
    const now = active.filter((p) => !victimsContain(p));
    const minReady = rs.spec.minReadySeconds ?? 0;
    const status = {
      replicas: now.length,
      fullyLabeledReplicas: now.length,
      readyReplicas: now.filter(isPodReady).length,
      availableReplicas: now.filter((p) => isPodAvailable(p, minReady, state.time)).length,
      observedGeneration: rs.metadata.generation ?? 1,
    };
    if (JSON.stringify(status) !== JSON.stringify(rs.status)) {
      rs.status = status;
      putObject(state, rs);
    }
  }
}

function victimsContain(p: Pod): boolean {
  return p.metadata.deletionTimestamp !== undefined;
}

/** Graceful delete: set deletionTimestamp; the kubelet stops containers and then removes the pod. */
export function markPodForDeletion(state: SimState, pod: Pod, gracePeriodSeconds?: number): void {
  if (pod.metadata.deletionTimestamp !== undefined) return;
  const grace = gracePeriodSeconds ?? pod.spec.terminationGracePeriodSeconds ?? 30;
  // The API server deletes a pod that never reached a node (or is deleted
  // with --grace-period=0 --force) right away: no kubelet has to stop it.
  if (!pod.spec.nodeName || grace === 0) {
    removeObject(state, pod);
    delete state.podRuntime[pod.metadata.uid];
    return;
  }
  pod.metadata.deletionTimestamp = state.time + grace;
  pod.metadata.deletionGracePeriodSeconds = grace;
  putObject(state, pod);
}

/** Pods of every ReplicaSet with the same controller as `rs` (the whole Deployment), or just its own. */
function relatedPods(state: SimState, rs: ReplicaSet): Pod[] {
  const owner = controllerOf(rs);
  const ns = rs.metadata.namespace ?? 'default';
  const siblings = owner
    ? new Set(
        listObjects(state, 'ReplicaSet', ns)
          .filter((r) => controllerOf(r)?.uid === owner.uid)
          .map((r) => r.metadata.uid),
      )
    : new Set([rs.metadata.uid]);
  return listObjects(state, 'Pod', ns).filter((p) => {
    const ref = controllerOf(p);
    return ref !== undefined && siblings.has(ref.uid);
  });
}
