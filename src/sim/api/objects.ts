// API server write operations. Each function mutates the given (draft)
// state: callers clone first. Errors carry the exact text kubectl prints.

import { logSim, refOf } from '../events';
import { kindInfo, qualifiedResource, type KindInfo } from '../kinds/registry';
import { formatInvalid } from '../kinds/validation';
import { canonicalJson, randomSuffix, randomUid } from '../names';
import { getObject, putObject, removeObject } from '../store';
import type { ApiError, Kind, KubeObject, Result, SimState } from '../types';
import { markPodForDeletion } from '../controllers/replicaset';
import { threeWayMerge } from './merge';

export const LAST_APPLIED = 'kubectl.kubernetes.io/last-applied-configuration';

export function notFound(info: KindInfo, name: string): ApiError {
  return {
    code: 'NotFound',
    message: `Error from server (NotFound): ${qualifiedResource(info)} "${name}" not found`,
  };
}

export function alreadyExists(info: KindInfo, name: string): ApiError {
  return {
    code: 'AlreadyExists',
    message: `Error from server (AlreadyExists): ${qualifiedResource(info)} "${name}" already exists`,
  };
}

function invalid(kind: string, name: string, errors: Parameters<typeof formatInvalid>[2]): ApiError {
  return { code: 'Invalid', message: formatInvalid(kind, name, errors) };
}

function logApi(state: SimState, verb: string, obj: KubeObject, extra = ''): void {
  const ns = obj.metadata.namespace ? `${obj.metadata.namespace}/` : '';
  logSim(state, {
    component: 'api-server',
    reason: verb,
    object: refOf(obj),
    message: `API server: ${verb} ${obj.kind} ${ns}${obj.metadata.name}${extra} (validated, saved to etcd)`,
  });
}

export interface CreateOptions {
  dryRun?: boolean;
}

/** POST: create a new object. `obj` comes from objectFromManifest or a generator (kubectl run/create). */
export function createObject(state: SimState, obj: KubeObject, opts: CreateOptions = {}): Result<KubeObject> {
  const info = kindInfo(obj.kind)!;
  if (!obj.metadata.name && obj.metadata.generateName) {
    obj.metadata.name = `${obj.metadata.generateName}${randomSuffix(state.rng)}`;
  }
  const ns = info.namespaced ? (obj.metadata.namespace ?? 'default') : undefined;
  if (info.namespaced) obj.metadata.namespace = ns!;
  const errors = info.validate?.(obj) ?? [];
  if (errors.length) return { ok: false, error: invalid(obj.kind, obj.metadata.name, errors) };
  if (getObject(state, obj.kind, obj.metadata.name, ns)) {
    return { ok: false, error: alreadyExists(info, obj.metadata.name) };
  }
  obj.metadata.uid = randomUid(state.rng);
  obj.metadata.creationTimestamp = state.time;
  info.defaults?.(state, obj);
  if (opts.dryRun) return { ok: true, value: obj };
  putObject(state, obj);
  logApi(state, 'create', obj);
  return { ok: true, value: obj };
}

/** The parts of an object a user controls (compared for apply's unchanged/configured). */
function userView(obj: KubeObject): string {
  const { labels, annotations } = obj.metadata;
  return canonicalJson({ labels, annotations, spec: obj.spec });
}

export type ApplyOutcome = 'created' | 'configured' | 'unchanged';

/**
 * kubectl apply (client-side): create with the last-applied annotation, or
 * three-way merge live / last-applied / manifest.
 */
export function applyObject(
  state: SimState,
  manifest: Record<string, unknown>,
  build: () => KubeObject,
): Result<{ obj: KubeObject; outcome: ApplyOutcome }> {
  const desired = build();
  const info = kindInfo(desired.kind)!;
  const ns = info.namespaced ? (desired.metadata.namespace ?? 'default') : undefined;
  const lastApplied = lastAppliedJson(manifest, info);
  const live = getObject(state, desired.kind, desired.metadata.name, ns);

  if (!live) {
    desired.metadata.annotations = { ...desired.metadata.annotations, [LAST_APPLIED]: lastApplied };
    const created = createObject(state, desired);
    return created.ok ? { ok: true, value: { obj: created.value, outcome: 'created' } } : created;
  }

  const lastRaw = live.metadata.annotations?.[LAST_APPLIED];
  const last = lastRaw ? (JSON.parse(lastRaw) as Record<string, unknown>) : {};
  // Like kubectl, the new manifest carries the last-applied annotation itself, so
  // its annotations map is never empty and annotations set by controllers survive.
  const desiredView = {
    metadata: {
      labels: desired.metadata.labels,
      annotations: { ...desired.metadata.annotations, [LAST_APPLIED]: lastApplied },
    },
    spec: desired.spec,
  };
  const lastView = { metadata: (last.metadata ?? {}) as object, spec: last.spec ?? {} };
  const liveView = {
    metadata: { labels: live.metadata.labels, annotations: live.metadata.annotations },
    spec: live.spec,
  };
  const merged = threeWayMerge(liveView, lastView, stripUndefined(desiredView)) as {
    metadata: { labels?: Record<string, string>; annotations?: Record<string, string> };
    spec: unknown;
  };

  const next = structuredClone(live) as KubeObject;
  next.metadata.labels = merged.metadata.labels;
  if (!next.metadata.labels || Object.keys(next.metadata.labels).length === 0) delete next.metadata.labels;
  next.metadata.annotations = { ...merged.metadata.annotations, [LAST_APPLIED]: lastApplied };
  (next as { spec: unknown }).spec = merged.spec;
  return updateObject(state, live, next, 'apply');
}

function stripUndefined<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** The annotation kubectl stores: the manifest as compact sorted JSON, with namespace and empty annotations filled in. */
export function lastAppliedJson(manifest: Record<string, unknown>, info: KindInfo): string {
  const m = structuredClone(manifest);
  const meta = { ...((m.metadata as Record<string, unknown> | undefined) ?? {}) };
  const annotations = { ...((meta.annotations as Record<string, string> | undefined) ?? {}) };
  delete annotations[LAST_APPLIED];
  meta.annotations = annotations;
  if (info.namespaced) meta.namespace ??= 'default';
  m.metadata = meta;
  return `${canonicalJson(m)}\n`;
}

/** PUT-like update with validation against the old object. Returns unchanged when nothing changed. */
export function updateObject(
  state: SimState,
  live: KubeObject,
  next: KubeObject,
  verb = 'update',
): Result<{ obj: KubeObject; outcome: ApplyOutcome }> {
  const info = kindInfo(live.kind)!;
  // Re-apply defaults to the new spec so removed defaulted fields come back.
  const defaulted = structuredClone(next);
  if (info.defaults) {
    const status = defaulted.status;
    const generation = defaulted.metadata.generation;
    info.defaults(state, defaulted);
    (defaulted as { status: unknown }).status = status;
    if (generation !== undefined) defaulted.metadata.generation = generation;
  }
  const errors = info.validate?.(defaulted, live) ?? [];
  if (errors.length) return { ok: false, error: invalid(live.kind, live.metadata.name, errors) };
  const changed = userView(defaulted) !== userView(live);
  if (!changed) return { ok: true, value: { obj: live, outcome: 'unchanged' } };
  if (canonicalJson(defaulted.spec) !== canonicalJson(live.spec)) {
    defaulted.metadata.generation = (live.metadata.generation ?? 1) + 1;
  }
  removeObject(state, live);
  putObject(state, defaulted);
  logApi(state, verb, defaulted);
  return { ok: true, value: { obj: defaulted, outcome: 'configured' } };
}

/** Read-modify-write helper for imperative commands (label, scale, set image, rollout ...). */
export function patchObject(
  state: SimState,
  kind: Kind,
  name: string,
  namespace: string | undefined,
  mutate: (obj: KubeObject) => ApiError | undefined,
): Result<{ obj: KubeObject; outcome: ApplyOutcome }> {
  const info = kindInfo(kind)!;
  const live = getObject(state, kind, name, namespace);
  if (!live) return { ok: false, error: notFound(info, name) };
  const next = structuredClone(live);
  const err = mutate(next);
  if (err) return { ok: false, error: err };
  // Label/annotation-only changes go through the same path.
  const labelsChanged =
    canonicalJson(next.metadata.labels ?? {}) !== canonicalJson(live.metadata.labels ?? {});
  const annotationsChanged =
    canonicalJson(next.metadata.annotations ?? {}) !== canonicalJson(live.metadata.annotations ?? {});
  if ((labelsChanged || annotationsChanged) && !info.validate) {
    removeObject(state, live);
    putObject(state, next);
    logApi(state, 'patch', next);
    return { ok: true, value: { obj: next, outcome: 'configured' } };
  }
  return updateObject(state, live, next, 'patch');
}

export interface DeleteOptions {
  gracePeriodSeconds?: number;
  force?: boolean;
}

export function deleteObject(
  state: SimState,
  kind: Kind,
  name: string,
  namespace: string | undefined,
  opts: DeleteOptions = {},
): Result<KubeObject> {
  const info = kindInfo(kind)!;
  const live = getObject(state, kind, name, namespace);
  if (!live) return { ok: false, error: notFound(info, name) };
  if (live.kind === 'Pod') {
    const grace = opts.force ? 0 : opts.gracePeriodSeconds;
    if (live.metadata.deletionTimestamp !== undefined && grace !== 0) {
      // Already terminating: nothing more to do.
      return { ok: true, value: live };
    }
    if (grace === 0) {
      removeObject(state, live);
      delete state.podRuntime[live.metadata.uid];
    } else {
      markPodForDeletion(state, live, grace);
    }
  } else {
    removeObject(state, live);
  }
  logApi(state, 'delete', live);
  return { ok: true, value: live };
}
