// The object store: what etcd holds behind the API server. All writes go
// through `put` so resourceVersion is always bumped.

import type { Kind, KubeObject, ObjectOfKind, SimState } from './types';

export const DEFAULT_NAMESPACE = 'default';

const CLUSTER_SCOPED: ReadonlySet<Kind> = new Set<Kind>(['Node']);

export function isClusterScoped(kind: Kind): boolean {
  return CLUSTER_SCOPED.has(kind);
}

export function objectKey(kind: Kind, namespace: string | undefined, name: string): string {
  return `${kind}/${isClusterScoped(kind) ? '' : (namespace ?? DEFAULT_NAMESPACE)}/${name}`;
}

export function keyOf(obj: KubeObject): string {
  return objectKey(obj.kind, obj.metadata.namespace, obj.metadata.name);
}

export function getObject<K extends Kind>(
  state: SimState,
  kind: K,
  name: string,
  namespace: string = DEFAULT_NAMESPACE,
): ObjectOfKind<K> | undefined {
  return state.objects[objectKey(kind, namespace, name)] as ObjectOfKind<K> | undefined;
}

/** List objects of a kind, sorted by namespace then name (etcd key order, like the real API). */
export function listObjects<K extends Kind>(
  state: SimState,
  kind: K,
  namespace?: string | 'all',
): ObjectOfKind<K>[] {
  const prefix = `${kind}/`;
  const out: ObjectOfKind<K>[] = [];
  for (const [key, obj] of Object.entries(state.objects)) {
    if (!key.startsWith(prefix)) continue;
    if (!isClusterScoped(kind) && namespace !== 'all') {
      if ((obj.metadata.namespace ?? DEFAULT_NAMESPACE) !== (namespace ?? DEFAULT_NAMESPACE)) continue;
    }
    out.push(obj as ObjectOfKind<K>);
  }
  return out.sort(
    (a, b) =>
      (a.metadata.namespace ?? '').localeCompare(b.metadata.namespace ?? '') ||
      compareNames(a.metadata.name, b.metadata.name),
  );
}

/** Byte-wise comparison like etcd key ordering. */
export function compareNames(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function nextResourceVersion(state: SimState): string {
  state.resourceVersion += 1;
  return String(state.resourceVersion);
}

/** Insert or replace an object, bumping its resourceVersion. Mutates state. */
export function putObject<T extends KubeObject>(state: SimState, obj: T): T {
  obj.metadata.resourceVersion = nextResourceVersion(state);
  state.objects[keyOf(obj)] = obj;
  return obj;
}

export function removeObject(state: SimState, obj: KubeObject): void {
  delete state.objects[keyOf(obj)];
}

export function findByUid(state: SimState, uid: string): KubeObject | undefined {
  return Object.values(state.objects).find((o) => o.metadata.uid === uid);
}
