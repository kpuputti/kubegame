import type { KubeObject } from '../types';
import { type FieldError, validateLabels, validateMeta } from './validation';

export function validateService(obj: KubeObject, old?: KubeObject): FieldError[] {
  if (obj.kind !== 'Service') return [];
  const errs = validateMeta(obj.metadata, { dns1035: true });
  const s = obj.spec;
  if (s.type && !['ClusterIP', 'NodePort', 'LoadBalancer', 'ExternalName'].includes(s.type)) {
    errs.push({
      type: 'Unsupported',
      field: 'spec.type',
      value: s.type,
      supported: ['ClusterIP', 'ExternalName', 'LoadBalancer', 'NodePort'],
    });
  }
  if (!s.ports || s.ports.length === 0) {
    errs.push({ type: 'Required', field: 'spec.ports' });
  } else {
    const names = new Set<string>();
    s.ports.forEach((p, i) => {
      const f = `spec.ports[${i}]`;
      if (s.ports.length > 1 && !p.name) errs.push({ type: 'Required', field: `${f}.name` });
      if (p.name) {
        if (names.has(p.name)) errs.push({ type: 'Duplicate', field: `${f}.name`, value: p.name });
        names.add(p.name);
      }
      if (!Number.isInteger(p.port) || p.port < 1 || p.port > 65535) {
        errs.push({
          type: 'Invalid',
          field: `${f}.port`,
          value: p.port,
          detail: 'must be between 1 and 65535, inclusive',
        });
      }
      if (typeof p.targetPort === 'number' && (p.targetPort < 1 || p.targetPort > 65535)) {
        errs.push({
          type: 'Invalid',
          field: `${f}.targetPort`,
          value: p.targetPort,
          detail: 'must be between 1 and 65535, inclusive',
        });
      }
      if (p.nodePort !== undefined) {
        if (s.type === 'ClusterIP' || !s.type) {
          errs.push({
            type: 'Forbidden',
            field: `${f}.nodePort`,
            detail: "may not be used when `type` is 'ClusterIP'",
          });
        } else if (p.nodePort < 30000 || p.nodePort > 32767) {
          errs.push({
            type: 'Invalid',
            field: `${f}.nodePort`,
            value: p.nodePort,
            detail: 'provided port is not in the valid range. The range of valid ports is 30000-32767',
          });
        }
      }
    });
  }
  errs.push(...validateLabels(s.selector, 'spec.selector'));
  if (
    old &&
    old.kind === 'Service' &&
    s.clusterIP &&
    old.spec.clusterIP &&
    s.clusterIP !== old.spec.clusterIP
  ) {
    errs.push({
      type: 'Invalid',
      field: 'spec.clusterIPs[0]',
      value: s.clusterIP,
      detail: 'may not change once set',
    });
  }
  return errs;
}
