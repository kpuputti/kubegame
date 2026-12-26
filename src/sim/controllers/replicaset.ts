// ReplicaSet controller: keeps the number of matching pods equal to
// spec.replicas, adopting orphans and creating/deleting pods as needed.

import { recordEvent, refOf } from '../events';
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

/** Rank pods for deletion: earlier in the list = deleted first (like the real controller). */
export function deletionRank(pods: Pod[], now: number): Pod[] {
  const phaseRank = (p: Pod) => (p.status.phase === 'Pending' ? 0 : p.status.phase === 'Unknown' ? 1 : 2);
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
    // 4. More restarts first.
    const restarts = (p: Pod) =>
      Math.max(0, ...(p.status.containerStatuses ?? []).map((c) => c.restartCount));
    if (restarts(a) !== restarts(b)) return restarts(b) - restarts(a);
    // 5. Newer before older.
    if (a.metadata.creationTimestamp !== b.metadata.creationTimestamp) {
      return b.metadata.creationTimestamp - a.metadata.creationTimestamp;
    }
    void now;
    return a.metadata.name < b.metadata.name ? -1 : 1;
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
          recordEvent(state, {
            component: 'replicaset-controller',
            object: refOf(rs),
            reason: 'Released',
            message: `Released pod ${pod.metadata.name}: its labels no longer match the selector`,
            explain: `ReplicaSet ${rs.metadata.name}: pod ${pod.metadata.name} no longer matches selector, releasing it`,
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
      recordEvent(state, {
        component: 'replicaset-controller',
        object: refOf(rs),
        reason: 'Adopted',
        message: `Adopted pod ${pod.metadata.name}`,
        explain: `ReplicaSet ${rs.metadata.name}: orphan pod ${pod.metadata.name} matches my selector, adopting it`,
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
      const victims = deletionRank(active, state.time).slice(0, -diff);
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
