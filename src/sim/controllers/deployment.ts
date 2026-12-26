// Deployment controller: owns ReplicaSets, one per pod template version.
// Rolling updates follow the real algorithm in
// pkg/controller/deployment/rolling.go (maxSurge rounds up, maxUnavailable
// rounds down, unhealthy old pods are cleaned up first).

import { logSim, recordEvent, refOf } from '../events';
import { canonicalJson, randomUid, templateHash } from '../names';
import { listObjects, putObject, removeObject } from '../store';
import type { Deployment, DeploymentCondition, PodTemplateSpec, ReplicaSet, SimState } from '../types';
import { controllerOf, controllerRef } from './replicaset';

export const REVISION_ANNOTATION = 'deployment.kubernetes.io/revision';
export const CHANGE_CAUSE_ANNOTATION = 'kubernetes.io/change-cause';
const DESIRED_ANNOTATION = 'deployment.kubernetes.io/desired-replicas';
const MAX_ANNOTATION = 'deployment.kubernetes.io/max-replicas';
export const HASH_LABEL = 'pod-template-hash';

/** Resolve an int-or-percent like "25%" against a total. */
export function scaledValue(
  v: number | string | undefined,
  total: number,
  roundUp: boolean,
  dflt: string,
): number {
  const value = v ?? dflt;
  if (typeof value === 'number') return value;
  const m = value.match(/^(\d+)%$/);
  if (!m) return Number.parseInt(value, 10) || 0;
  const raw = (Number(m[1]) * total) / 100;
  return roundUp ? Math.ceil(raw) : Math.floor(raw);
}

export function resolveFenceposts(d: Deployment): { maxSurge: number; maxUnavailable: number } {
  const desired = d.spec.replicas ?? 1;
  // deploymentutil.MaxSurge/MaxUnavailable return 0 for Recreate.
  if ((d.spec.strategy?.type ?? 'RollingUpdate') !== 'RollingUpdate')
    return { maxSurge: 0, maxUnavailable: 0 };
  const ru = d.spec.strategy?.rollingUpdate;
  const maxSurge = scaledValue(ru?.maxSurge, desired, true, '25%');
  let maxUnavailable = scaledValue(ru?.maxUnavailable, desired, false, '25%');
  if (maxSurge === 0 && maxUnavailable === 0) maxUnavailable = 1;
  if (maxUnavailable > desired) maxUnavailable = desired;
  return { maxSurge, maxUnavailable };
}

function templateWithoutHash(t: PodTemplateSpec): PodTemplateSpec {
  const copy = structuredClone(t);
  if (copy.metadata.labels) {
    delete copy.metadata.labels[HASH_LABEL];
  }
  return copy;
}

export function templatesEqual(a: PodTemplateSpec, b: PodTemplateSpec): boolean {
  return canonicalJson(templateWithoutHash(a)) === canonicalJson(templateWithoutHash(b));
}

export function revisionOf(rs: ReplicaSet): number {
  return Number(rs.metadata.annotations?.[REVISION_ANNOTATION] ?? 0);
}

export function ownedReplicaSets(state: SimState, d: Deployment): ReplicaSet[] {
  return listObjects(state, 'ReplicaSet', d.metadata.namespace ?? 'default')
    .filter((rs) => controllerOf(rs)?.uid === d.metadata.uid && !rs.metadata.deletionTimestamp)
    .sort(
      (a, b) =>
        a.metadata.creationTimestamp - b.metadata.creationTimestamp ||
        (a.metadata.name < b.metadata.name ? -1 : 1),
    );
}

function replicas(rs: ReplicaSet): number {
  return rs.spec.replicas ?? 0;
}

/** Scale a ReplicaSet and refresh its desired/max-replicas annotations. Returns true if the size changed. */
function scaleRS(state: SimState, d: Deployment, rs: ReplicaSet, to: number, why: string): boolean {
  const from = replicas(rs);
  const desired = String(d.spec.replicas ?? 1);
  const max = String((d.spec.replicas ?? 1) + resolveFenceposts(d).maxSurge);
  const annotationsStale =
    rs.metadata.annotations?.[DESIRED_ANNOTATION] !== desired ||
    rs.metadata.annotations[MAX_ANNOTATION] !== max;
  if (from === to && !annotationsStale) return false;
  rs.metadata.annotations = {
    ...rs.metadata.annotations,
    [DESIRED_ANNOTATION]: desired,
    [MAX_ANNOTATION]: max,
  };
  if (from !== to) {
    rs.spec.replicas = to;
    rs.metadata.generation = (rs.metadata.generation ?? 1) + 1;
  }
  putObject(state, rs);
  if (from === to) return false;
  scaleEvent(state, d, rs, from, to, why);
  return true;
}

function scaleEvent(
  state: SimState,
  d: Deployment,
  rs: ReplicaSet,
  from: number,
  to: number,
  why: string,
): void {
  const dir = to > from ? 'up' : 'down';
  recordEvent(state, {
    component: 'deployment-controller',
    object: refOf(d),
    reason: 'ScalingReplicaSet',
    message: `Scaled ${dir} replica set ${rs.metadata.name} from ${from} to ${to}`,
    explain: `Deployment ${d.metadata.name}: scaling ${rs.metadata.name} ${dir} ${from} → ${to} (${why})`,
  });
}

function createNewRS(state: SimState, d: Deployment, revision: number, initialReplicas: number): ReplicaSet {
  const ns = d.metadata.namespace ?? 'default';
  let collision = 0;
  let hash = templateHash(templateWithoutHash(d.spec.template), collision);
  while (state.objects[`ReplicaSet/${ns}/${d.metadata.name}-${hash}`]) {
    collision += 1;
    hash = templateHash(templateWithoutHash(d.spec.template), collision);
  }
  const template = structuredClone(d.spec.template);
  template.metadata.labels = { ...template.metadata.labels, [HASH_LABEL]: hash };
  const annotations: Record<string, string> = {
    [DESIRED_ANNOTATION]: String(d.spec.replicas ?? 1),
    [MAX_ANNOTATION]: String((d.spec.replicas ?? 1) + resolveFenceposts(d).maxSurge),
    [REVISION_ANNOTATION]: String(revision),
  };
  const cause = d.metadata.annotations?.[CHANGE_CAUSE_ANNOTATION];
  if (cause) annotations[CHANGE_CAUSE_ANNOTATION] = cause;
  const rs: ReplicaSet = {
    apiVersion: 'apps/v1',
    kind: 'ReplicaSet',
    metadata: {
      name: `${d.metadata.name}-${hash}`,
      namespace: ns,
      uid: randomUid(state.rng),
      resourceVersion: '0',
      generation: 1,
      creationTimestamp: state.time,
      labels: { ...d.spec.template.metadata.labels, [HASH_LABEL]: hash },
      annotations,
      ownerReferences: [controllerRef(d)],
    },
    spec: {
      replicas: initialReplicas,
      selector: {
        ...d.spec.selector,
        matchLabels: { ...d.spec.selector.matchLabels, [HASH_LABEL]: hash },
      },
      template,
      ...(d.spec.minReadySeconds ? { minReadySeconds: d.spec.minReadySeconds } : {}),
    },
    status: { replicas: 0 },
  };
  putObject(state, rs);
  return rs;
}

function setDeploymentCondition(
  d: Deployment,
  type: DeploymentCondition['type'],
  status: DeploymentCondition['status'],
  reason: string,
  message: string,
  now: number,
  touch = false,
): void {
  d.status.conditions ??= [];
  const existing = d.status.conditions.find((c) => c.type === type);
  if (existing) {
    // Like deploymentutil.SetDeploymentCondition: same status and reason is a no-op, unless the
    // caller forces an update (the "is progressing" refresh).
    if (existing.status === status && existing.reason === reason && !touch) return;
    if (existing.status !== status) existing.lastTransitionTime = now;
    existing.lastUpdateTime = now;
    existing.status = status;
    existing.reason = reason;
    existing.message = message;
  } else {
    d.status.conditions.push({ type, status, reason, message, lastUpdateTime: now, lastTransitionTime: now });
  }
  d.status.conditions.sort((a, b) => (a.type === 'Available' ? -1 : b.type === 'Available' ? 1 : 0));
}

export function runDeploymentController(state: SimState): void {
  for (const d of listObjects(state, 'Deployment', 'all')) {
    if (d.metadata.deletionTimestamp) continue;
    syncDeployment(state, d);
  }
}

function syncDeployment(state: SimState, d: Deployment): void {
  const before = JSON.stringify(d);
  checkPausedConditions(d, state.time);
  const desired = d.spec.replicas ?? 1;
  const all = ownedReplicaSets(state, d);
  let newRS = all.find((rs) => templatesEqual(rs.spec.template, d.spec.template));
  const oldRSs = all.filter((rs) => rs !== newRS);
  const maxOldRevision = Math.max(0, ...oldRSs.map(revisionOf));
  const { maxSurge, maxUnavailable } = resolveFenceposts(d);
  const strategy = d.spec.strategy?.type ?? 'RollingUpdate';

  if (newRS) {
    // Sync revision and annotations onto the current ReplicaSet (rollback re-uses an old one).
    if (revisionOf(newRS) <= maxOldRevision) {
      newRS.metadata.annotations = {
        ...newRS.metadata.annotations,
        [REVISION_ANNOTATION]: String(maxOldRevision + 1),
      };
      putObject(state, newRS);
    }
    const cause = d.metadata.annotations?.[CHANGE_CAUSE_ANNOTATION];
    if (cause && newRS.metadata.annotations?.[CHANGE_CAUSE_ANNOTATION] !== cause) {
      newRS.metadata.annotations = { ...newRS.metadata.annotations, [CHANGE_CAUSE_ANNOTATION]: cause };
      putObject(state, newRS);
    }
  }

  // Like the real controller: a paused Deployment, or a change of spec.replicas, only scales the
  // existing ReplicaSets (proportionally during a rollout) and starts no rollout step.
  const scalingOnly = Boolean(d.spec.paused) || isScalingEvent(d, all);
  if (scalingOnly) {
    scaleDeployment(state, d, newRS, oldRSs);
    if (d.spec.paused) cleanupHistory(state, d, oldRSs);
  } else {
    if (strategy === 'Recreate') {
      // Wait until every pod of the old ReplicaSets is gone (not just scaled down).
      const oldUids = new Set(oldRSs.map((rs) => rs.metadata.uid));
      const oldPodsLeft = listObjects(state, 'Pod', d.metadata.namespace ?? 'default').some(
        (p) =>
          p.metadata.ownerReferences?.some((r) => oldUids.has(r.uid)) &&
          p.status.phase !== 'Succeeded' &&
          p.status.phase !== 'Failed',
      );
      const oldActive = oldRSs.filter((rs) => replicas(rs) > 0 || oldPodsLeft);
      for (const rs of oldRSs)
        if (replicas(rs) > 0) scaleRS(state, d, rs, 0, 'Recreate: stop old pods first');
      if (oldActive.length === 0) {
        if (!newRS) {
          newRS = createNewRS(state, d, maxOldRevision + 1, desired);
          newReplicaSetCreated(state, d, newRS);
          if (desired > 0) scaleEvent(state, d, newRS, 0, desired, 'Recreate: old pods gone');
        } else {
          scaleRS(state, d, newRS, desired, 'Recreate: old pods gone');
        }
      }
    } else {
      // Rolling update: scale up the new ReplicaSet as far as maxSurge allows.
      const total = all.reduce((n, rs) => n + replicas(rs), 0);
      const maxTotal = desired + maxSurge;
      // Like reconcileNewReplicaSet then reconcileOldReplicaSets: old ones only scale down
      // in a sync where the new one didn't scale up.
      let scaledNew = false;
      if (!newRS) {
        // The real controller creates the ReplicaSet at its initial size (generation 1)
        // and reports it as a scale-up from 0.
        const count = Math.max(0, Math.min(maxTotal - total, desired));
        newRS = createNewRS(state, d, maxOldRevision + 1, count);
        newReplicaSetCreated(state, d, newRS);
        if (count > 0)
          scaleEvent(
            state,
            d,
            newRS,
            0,
            count,
            oldRSs.length ? `maxSurge ${maxSurge} allows ${count} extra` : 'new Deployment',
          );
        scaledNew = true;
      } else if (replicas(newRS) > desired) {
        scaledNew = scaleRS(state, d, newRS, desired, `${desired} desired`);
      } else if (replicas(newRS) < desired) {
        if (total < maxTotal) {
          const count = replicas(newRS) + Math.min(maxTotal - total, desired - replicas(newRS));
          scaledNew = scaleRS(
            state,
            d,
            newRS,
            count,
            oldRSs.some((r) => replicas(r) > 0)
              ? `rolling update, maxSurge ${maxSurge}`
              : `${desired} desired`,
          );
        }
      }
      if (!scaledNew) reconcileOld(state, d, newRS, oldRSs, maxUnavailable);
    }

    if (newRS && deploymentComplete(d, all.concat(all.includes(newRS) ? [] : [newRS]), newRS)) {
      cleanupHistory(state, d, oldRSs);
    }
  }

  // ---- status ----
  const current = ownedReplicaSets(state, d);
  const nrs = current.find((rs) => templatesEqual(rs.spec.template, d.spec.template));
  const sum = (f: (rs: ReplicaSet) => number) => current.reduce((n, rs) => n + f(rs), 0);
  const available = sum((rs) => rs.status.availableReplicas ?? 0);
  d.status.observedGeneration = d.metadata.generation ?? 1;
  d.status.replicas = sum((rs) => rs.status.replicas);
  d.status.updatedReplicas = nrs?.status.replicas ?? 0;
  d.status.readyReplicas = sum((rs) => rs.status.readyReplicas ?? 0);
  d.status.availableReplicas = available;
  d.status.unavailableReplicas = Math.max(
    0,
    sum((rs) => rs.status.replicas) - available,
    desired - available,
  );
  for (const k of [
    'readyReplicas',
    'availableReplicas',
    'unavailableReplicas',
    'updatedReplicas',
    'replicas',
  ] as const) {
    if (d.status[k] === 0) delete d.status[k];
  }
  if (available >= desired - maxUnavailable) {
    setDeploymentCondition(
      d,
      'Available',
      'True',
      'MinimumReplicasAvailable',
      'Deployment has minimum availability.',
      state.time,
    );
  } else {
    setDeploymentCondition(
      d,
      'Available',
      'False',
      'MinimumReplicasUnavailable',
      'Deployment does not have minimum availability.',
      state.time,
    );
  }
  if (!scalingOnly) syncRolloutStatus(state, d, JSON.parse(before) as Deployment, nrs);
  if (nrs && d.metadata.annotations?.[REVISION_ANNOTATION] !== String(revisionOf(nrs))) {
    d.metadata.annotations = { ...d.metadata.annotations, [REVISION_ANNOTATION]: String(revisionOf(nrs)) };
  }
  if (JSON.stringify(d) !== before) putObject(state, d);
}

/** checkPausedConditions in pkg/controller/deployment/sync.go. */
function checkPausedConditions(d: Deployment, now: number): void {
  const cond = d.status.conditions?.find((c) => c.type === 'Progressing');
  if (cond?.reason === 'ProgressDeadlineExceeded') return;
  const pausedCond = cond?.reason === 'DeploymentPaused';
  if (d.spec.paused && !pausedCond) {
    setDeploymentCondition(d, 'Progressing', 'Unknown', 'DeploymentPaused', 'Deployment is paused', now);
  } else if (!d.spec.paused && pausedCond) {
    setDeploymentCondition(d, 'Progressing', 'Unknown', 'DeploymentResumed', 'Deployment is resumed', now);
  }
}

/** syncRolloutStatus in pkg/controller/deployment/progress.go. */
function syncRolloutStatus(
  state: SimState,
  d: Deployment,
  old: Deployment,
  nrs: ReplicaSet | undefined,
): void {
  const n = (v: number | undefined) => v ?? 0;
  const desired = d.spec.replicas ?? 1;
  const cond = d.status.conditions?.find((c) => c.type === 'Progressing');
  // A finished rollout isn't re-estimated: later dips in availability don't change Progressing.
  const isComplete =
    n(d.status.replicas) === n(d.status.updatedReplicas) && cond?.reason === 'NewReplicaSetAvailable';
  if (isComplete) return;
  const subject = nrs ? `ReplicaSet "${nrs.metadata.name}"` : `Deployment "${d.metadata.name}"`;
  const complete =
    n(d.status.updatedReplicas) === desired &&
    n(d.status.replicas) === desired &&
    n(d.status.availableReplicas) === desired;
  const oldOld = n(old.status.replicas) - n(old.status.updatedReplicas);
  const newOld = n(d.status.replicas) - n(d.status.updatedReplicas);
  const progressing =
    n(d.status.updatedReplicas) > n(old.status.updatedReplicas) ||
    newOld < oldOld ||
    n(d.status.readyReplicas) > n(old.status.readyReplicas) ||
    n(d.status.availableReplicas) > n(old.status.availableReplicas);
  const deadline = d.spec.progressDeadlineSeconds ?? 600;
  if (complete) {
    setDeploymentCondition(
      d,
      'Progressing',
      'True',
      'NewReplicaSetAvailable',
      `${subject} has successfully progressed.`,
      state.time,
    );
  } else if (progressing) {
    setDeploymentCondition(
      d,
      'Progressing',
      'True',
      'ReplicaSetUpdated',
      `${subject} is progressing.`,
      state.time,
      true,
    );
  } else if (
    cond &&
    cond.reason !== 'NewReplicaSetAvailable' &&
    cond.reason !== 'ProgressDeadlineExceeded' &&
    state.time - cond.lastUpdateTime > deadline
  ) {
    setDeploymentCondition(
      d,
      'Progressing',
      'False',
      'ProgressDeadlineExceeded',
      `${subject} has timed out progressing.`,
      state.time,
    );
    // The real controller only sets the condition (no Event), so this goes to the reasoning log only.
    logSim(state, {
      component: 'deployment-controller',
      object: refOf(d),
      reason: 'ProgressDeadlineExceeded',
      type: 'Warning',
      message: `Deployment ${d.metadata.name}: no progress for ${deadline}s, marking the rollout as failed (pods keep retrying)`,
    });
  }
}

/** isScalingEvent: an active ReplicaSet was sized for a different spec.replicas. */
function isScalingEvent(d: Deployment, all: ReplicaSet[]): boolean {
  const desired = d.spec.replicas ?? 1;
  return all.some((rs) => {
    const annotated = rs.metadata.annotations?.[DESIRED_ANNOTATION];
    return replicas(rs) > 0 && annotated !== undefined && Number(annotated) !== desired;
  });
}

/** Go's integer.RoundToInt32: round half away from zero. */
function roundHalfAway(x: number): number {
  return x < 0 ? Math.ceil(x - 0.5) : Math.floor(x + 0.5);
}

/**
 * scale() in pkg/controller/deployment/sync.go: one active ReplicaSet takes the whole
 * count; otherwise a rolling Deployment spreads the change over its ReplicaSets in
 * proportion to their size, with leftovers going to the largest.
 */
function scaleDeployment(
  state: SimState,
  d: Deployment,
  newRS: ReplicaSet | undefined,
  oldRSs: ReplicaSet[],
): boolean {
  const desired = d.spec.replicas ?? 1;
  const byNewest = [...oldRSs].sort((a, b) => b.metadata.creationTimestamp - a.metadata.creationTimestamp);
  const active = [...byNewest, ...(newRS ? [newRS] : [])].filter((rs) => replicas(rs) > 0);
  const single = active.length === 1 ? active[0] : active.length === 0 ? (newRS ?? byNewest[0]) : undefined;
  if (single) return scaleRS(state, d, single, desired, `${desired} desired`);
  const saturated =
    newRS &&
    replicas(newRS) === desired &&
    newRS.metadata.annotations?.[DESIRED_ANNOTATION] === String(desired) &&
    (newRS.status.availableReplicas ?? 0) === desired;
  if (saturated) {
    let changed = false;
    for (const rs of oldRSs)
      if (replicas(rs) > 0) changed = scaleRS(state, d, rs, 0, 'new ReplicaSet is saturated') || changed;
    return changed;
  }
  if ((d.spec.strategy?.type ?? 'RollingUpdate') !== 'RollingUpdate') return false;
  const { maxSurge } = resolveFenceposts(d);
  const total = active.reduce((n, rs) => n + replicas(rs), 0);
  const allowed = desired > 0 ? desired + maxSurge : 0;
  const toAdd = allowed - total;
  // Largest first; ties: newer first when scaling up, older first when scaling down.
  const sorted = [...active].sort(
    (a, b) =>
      replicas(b) - replicas(a) ||
      (toAdd > 0 ? -1 : 1) * (a.metadata.creationTimestamp - b.metadata.creationTimestamp),
  );
  const sizes = new Map<ReplicaSet, number>();
  let added = 0;
  for (const rs of sorted) {
    let proportion = 0;
    if (toAdd !== 0 && toAdd !== added) {
      let fraction: number;
      if (desired === 0) fraction = -replicas(rs);
      else {
        const annotatedMax =
          Number(rs.metadata.annotations?.[MAX_ANNOTATION] ?? 0) || (d.status.replicas ?? 0);
        fraction = roundHalfAway((replicas(rs) * (desired + maxSurge)) / annotatedMax) - replicas(rs);
      }
      const left = toAdd - added;
      proportion = toAdd > 0 ? Math.min(fraction, left) : Math.max(fraction, left);
    }
    sizes.set(rs, replicas(rs) + proportion);
    added += proportion;
  }
  let changed = false;
  sorted.forEach((rs, i) => {
    let size = sizes.get(rs)!;
    if (i === 0 && toAdd !== 0) size = Math.max(0, size + (toAdd - added));
    changed = scaleRS(state, d, rs, size, `proportional scaling to ${desired} replicas`) || changed;
  });
  return changed;
}

function newReplicaSetCreated(state: SimState, d: Deployment, rs: ReplicaSet): void {
  setDeploymentCondition(
    d,
    'Progressing',
    'True',
    'NewReplicaSetCreated',
    `Created new replica set "${rs.metadata.name}"`,
    state.time,
    true,
  );
  d.metadata.annotations = {
    ...d.metadata.annotations,
    [REVISION_ANNOTATION]: rs.metadata.annotations![REVISION_ANNOTATION]!,
  };
}

function reconcileOld(
  state: SimState,
  d: Deployment,
  newRS: ReplicaSet,
  oldRSs: ReplicaSet[],
  maxUnavailable: number,
): boolean {
  const desired = d.spec.replicas ?? 1;
  const oldPods = oldRSs.reduce((n, rs) => n + replicas(rs), 0);
  if (oldPods === 0) return false;
  const all = [...oldRSs, newRS];
  const allPods = all.reduce((n, rs) => n + replicas(rs), 0);
  const minAvailable = desired - maxUnavailable;
  const newUnavailable = replicas(newRS) - (newRS.status.availableReplicas ?? 0);
  const maxScaledDown = allPods - minAvailable - newUnavailable;
  if (maxScaledDown <= 0) return false;

  let scaled = 0;
  // 1. Old ReplicaSets' unhealthy pods go first: they aren't serving anyway.
  for (const rs of oldRSs) {
    if (scaled >= maxScaledDown) break;
    const unavailable = replicas(rs) - (rs.status.availableReplicas ?? 0);
    if (replicas(rs) === 0 || unavailable <= 0) continue;
    const count = Math.min(maxScaledDown - scaled, unavailable);
    scaleRS(state, d, rs, replicas(rs) - count, 'removing unavailable old pods first');
    scaled += count;
  }
  // 2. Then scale down old pods as long as minAvailable stays satisfied.
  const availableNow = all.reduce((n, rs) => n + (rs.status.availableReplicas ?? 0), 0);
  if (availableNow > minAvailable) {
    const target = availableNow - minAvailable;
    let done = 0;
    for (const rs of oldRSs) {
      if (done >= target) break;
      if (replicas(rs) === 0) continue;
      const count = Math.min(replicas(rs), target - done);
      scaleRS(
        state,
        d,
        rs,
        replicas(rs) - count,
        `${availableNow} available, need at least ${minAvailable} (maxUnavailable ${maxUnavailable})`,
      );
      done += count;
    }
    scaled += done;
  }
  return scaled > 0;
}

export function deploymentComplete(d: Deployment, all: ReplicaSet[], newRS: ReplicaSet): boolean {
  const desired = d.spec.replicas ?? 1;
  const total = all.reduce((n, rs) => n + rs.status.replicas, 0);
  return (
    newRS.status.replicas === desired &&
    (newRS.status.availableReplicas ?? 0) === desired &&
    replicas(newRS) === desired &&
    total === desired
  );
}

function cleanupHistory(state: SimState, d: Deployment, oldRSs: ReplicaSet[]): void {
  const limit = d.spec.revisionHistoryLimit ?? 10;
  const idle = oldRSs
    .filter((rs) => replicas(rs) === 0 && rs.status.replicas === 0)
    .sort((a, b) => revisionOf(a) - revisionOf(b));
  const excess = idle.length - limit;
  for (let i = 0; i < excess; i++) {
    removeObject(state, idle[i]!);
  }
}
