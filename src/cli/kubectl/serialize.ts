// Sim objects → the JSON shape the real API server returns, for -o yaml/json
// and dry-run output. Times become RFC 3339 strings and fields the real API
// always fills in (but the sim doesn't track) are added. Volumes and the
// service-account token mount are left out (docs/SIMPLIFICATIONS.md).

import YAML from 'yaml';
import { toRfc3339 } from '../../sim/time';
import type { KubeObject, Pod } from '../../sim/types';
import { SA_MOUNT_PATH, saVolumeJson, saVolumeName } from './saVolume';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type JsonObject = { [k: string]: Json };

const TIME_FIELDS = new Set([
  'creationTimestamp',
  'deletionTimestamp',
  'lastTransitionTime',
  'lastUpdateTime',
  'lastHeartbeatTime',
  'startedAt',
  'finishedAt',
  'startTime',
  'firstTimestamp',
  'lastTimestamp',
  'timeAdded',
]);

/** Deep copy that drops undefined and turns sim-second timestamps into RFC 3339. */
function plain(v: unknown, key = ''): Json | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v === 'number' && TIME_FIELDS.has(key)) return toRfc3339(v);
  if (Array.isArray(v)) return v.map((x) => plain(x) ?? null);
  if (typeof v === 'object') {
    const out: JsonObject = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const p = plain(x, k);
      if (p !== undefined) out[k] = p;
    }
    return out;
  }
  return v as Json;
}

function obj(v: Json | undefined): JsonObject {
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

function podSpecExtras(spec: JsonObject): void {
  for (const c of (spec.containers as JsonObject[] | undefined) ?? []) {
    c.resources ??= {};
    for (const p of (c.ports as JsonObject[] | undefined) ?? []) p.protocol ??= 'TCP';
  }
  spec.securityContext ??= {};
}

function podExtras(o: JsonObject, pod: Pod): void {
  const meta = obj(o.metadata);
  meta.generation ??= 1;
  const spec = obj(o.spec);
  podSpecExtras(spec);
  if (spec.serviceAccountName !== undefined) spec.serviceAccount = spec.serviceAccountName;
  const vol = saVolumeName(pod);
  const mount = (): JsonObject => ({ mountPath: SA_MOUNT_PATH, name: vol, readOnly: true });
  for (const c of (spec.containers as JsonObject[] | undefined) ?? []) c.volumeMounts = [mount()];
  spec.volumes = [saVolumeJson(vol) as JsonObject];
  const status = obj(o.status);
  const generation = meta.generation;
  for (const c of (status.conditions as JsonObject[] | undefined) ?? []) {
    c.lastProbeTime = null;
    c.observedGeneration = generation;
  }
  for (const cs of (status.containerStatuses as JsonObject[] | undefined) ?? []) {
    cs.resources ??= {};
    if (!cs.containerID) delete cs.containerID;
    if (cs.imageID === undefined) cs.imageID = '';
    if (cs.containerID) {
      cs.user = { linux: { gid: 0, supplementalGroups: [0], uid: 0 } };
      cs.volumeMounts = [{ ...mount(), recursiveReadOnly: 'Disabled' }];
    }
  }
  if (typeof status.hostIP === 'string') status.hostIPs = [{ ip: status.hostIP }];
  if (typeof status.podIP === 'string') status.podIPs = [{ ip: status.podIP }];
  if (status.phase) status.observedGeneration = generation;
  if (o.status !== undefined) status.resources ??= {};
}

function templateExtras(o: JsonObject): void {
  const template = obj(obj(o.spec).template);
  podSpecExtras(obj(template.spec));
}

function workloadStatusExtras(o: JsonObject): void {
  const status = obj(o.status);
  status.terminatingReplicas ??= 0;
  for (const k of ['readyReplicas', 'availableReplicas', 'updatedReplicas', 'unavailableReplicas']) {
    if (status[k] === 0) delete status[k];
  }
}

/** The object as `kubectl get -o json|yaml` shows it. */
export function toApiJson(o: KubeObject): JsonObject {
  const out = obj(plain(o));
  if (o.spec === undefined) delete out.spec;
  if (o.status === undefined) delete out.status;
  switch (o.kind) {
    case 'Pod':
      podExtras(out, o);
      break;
    case 'Deployment':
    case 'ReplicaSet':
      templateExtras(out);
      if (o.status) workloadStatusExtras(out);
      break;
    case 'Event':
      out.eventTime = null;
      out.reportingComponent ??= '';
      out.reportingInstance ??= '';
      break;
    default:
      break;
  }
  return out;
}

/** kubectl wraps several objects in a List. */
export function listJson(items: JsonObject[]): JsonObject {
  return { apiVersion: 'v1', items, kind: 'List', metadata: { resourceVersion: '' } };
}

function sortKeys(v: Json): Json {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    const out: JsonObject = {};
    for (const k of Object.keys(v).sort()) out[k] = sortKeys(v[k]!);
    return out;
  }
  return v;
}

/** kubectl -o json: keys sorted, 4-space indent. */
export function toJsonText(v: JsonObject): string {
  return `${JSON.stringify(sortKeys(v), null, 4)}\n`;
}

/** kubectl -o yaml: keys sorted, sequences not indented, YAML 1.1 quoting (like go-yaml). */
export function toYamlText(v: JsonObject): string {
  return YAML.stringify(v, {
    version: '1.1',
    indentSeq: false,
    sortMapEntries: true,
    lineWidth: 0,
    minContentWidth: 0,
  });
}

export type { Json, JsonObject };
