// --field-selector support for the fields real Kubernetes indexes and the
// simulator models.

import type { KubeObject } from '../../sim/types';
import { KubectlError } from './context';

type Getter = (o: KubeObject) => string | undefined;

const COMMON: Record<string, Getter> = {
  'metadata.name': (o) => o.metadata.name,
  'metadata.namespace': (o) => o.metadata.namespace ?? '',
};

const BY_KIND: Partial<Record<KubeObject['kind'], Record<string, Getter>>> = {
  Pod: {
    'status.phase': (o) => (o.kind === 'Pod' ? o.status.phase : undefined),
    'spec.nodeName': (o) => (o.kind === 'Pod' ? (o.spec.nodeName ?? '') : undefined),
    'spec.restartPolicy': (o) => (o.kind === 'Pod' ? (o.spec.restartPolicy ?? 'Always') : undefined),
    'status.podIP': (o) => (o.kind === 'Pod' ? (o.status.podIP ?? '') : undefined),
  },
  Event: {
    type: (o) => (o.kind === 'Event' ? o.type : undefined),
    reason: (o) => (o.kind === 'Event' ? o.reason : undefined),
    'involvedObject.kind': (o) => (o.kind === 'Event' ? o.involvedObject.kind : undefined),
    'involvedObject.name': (o) => (o.kind === 'Event' ? o.involvedObject.name : undefined),
    'involvedObject.namespace': (o) => (o.kind === 'Event' ? (o.involvedObject.namespace ?? '') : undefined),
    'involvedObject.uid': (o) => (o.kind === 'Event' ? (o.involvedObject.uid ?? '') : undefined),
    'involvedObject.fieldPath': (o) => (o.kind === 'Event' ? (o.involvedObject.fieldPath ?? '') : undefined),
    source: (o) => (o.kind === 'Event' ? o.source.component : undefined),
  },
  Node: {
    'spec.unschedulable': (o) => (o.kind === 'Node' ? String(o.spec.unschedulable ?? false) : undefined),
  },
};

interface Req {
  field: string;
  op: '=' | '!=';
  value: string;
  get: Getter;
}

export function parseFieldSelector(kind: KubeObject['kind'], query: string): (o: KubeObject) => boolean {
  const reqs: Req[] = [];
  for (const part of query.split(',').filter(Boolean)) {
    const m = part.match(/^([^=!]+)(==|=|!=)(.*)$/);
    if (!m) throw new KubectlError(`error: invalid field selector: '${part}'`);
    const field = m[1]!.trim();
    const get = COMMON[field] ?? BY_KIND[kind]?.[field];
    if (!get) {
      const known = [...Object.keys(COMMON), ...Object.keys(BY_KIND[kind] ?? {})].join(', ');
      throw new KubectlError(
        `kubegame: the field selector "${field}" is not supported for ${kind} objects in this simulator (supported: ${known}).`,
      );
    }
    reqs.push({ field, op: m[2] === '!=' ? '!=' : '=', value: m[3]!.trim(), get });
  }
  return (o) => reqs.every((r) => (r.get(o) === r.value) === (r.op === '='));
}
