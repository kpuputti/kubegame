// Three-way merge used by `kubectl apply`, close to a strategic merge patch:
// maps merge recursively, fields removed from the manifest since the last
// apply are deleted, and lists of named things (containers, ports, env)
// merge item by item so server defaults inside them survive.

type Json = unknown;
type JsonObject = Record<string, Json>;

const isObject = (v: Json): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Merge keys for lists, by field name (from the Kubernetes strategic-merge-patch tags). */
const MERGE_KEYS: Record<string, string> = {
  containers: 'name',
  initContainers: 'name',
  env: 'name',
  volumes: 'name',
  volumeMounts: 'mountPath',
  tolerations: 'key',
};

/** Container ports merge by containerPort; Service ports by port. */
function mergeKeyFor(field: string, items: Json[]): string | undefined {
  if (field === 'ports') {
    const first = items.find(isObject);
    if (first && 'containerPort' in first) return 'containerPort';
    if (first && 'port' in first) return 'port';
  }
  return MERGE_KEYS[field];
}

export function threeWayMerge(live: Json, last: Json, desired: Json, field = ''): Json {
  if (isObject(desired)) {
    const base: JsonObject = isObject(live) ? structuredClone(live) : {};
    const lastObj = isObject(last) ? last : {};
    for (const [k, v] of Object.entries(desired)) {
      if (v === null) {
        delete base[k];
        continue;
      }
      base[k] = threeWayMerge(base[k], lastObj[k], v, k);
    }
    for (const k of Object.keys(lastObj)) {
      if (!(k in desired)) delete base[k];
    }
    return base;
  }
  if (Array.isArray(desired)) {
    const key = mergeKeyFor(field, desired);
    if (!key || !Array.isArray(live)) return structuredClone(desired);
    const liveItems = live.filter(isObject);
    const lastItems = Array.isArray(last) ? last.filter(isObject) : [];
    return desired.map((item) => {
      if (!isObject(item)) return structuredClone(item);
      const match = liveItems.find((l) => l[key] === item[key]);
      const lastMatch = lastItems.find((l) => l[key] === item[key]);
      return match ? threeWayMerge(match, lastMatch, item) : structuredClone(item);
    });
  }
  return structuredClone(desired);
}
