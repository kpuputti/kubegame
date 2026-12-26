// Pod validation with the API server's field paths and wording.

import { canonicalJson } from '../names';
import type { KubeObject, PodSpec } from '../types';
import { type FieldError, validateDnsLabelField, validateMeta } from './validation';

export function validatePodSpec(
  spec: PodSpec | undefined,
  path: string,
  opts: { restartAlwaysOnly?: boolean } = {},
): FieldError[] {
  const errs: FieldError[] = [];
  const containers = spec?.containers;
  if (!containers || containers.length === 0) {
    errs.push({ type: 'Required', field: `${path}.containers` });
    return errs;
  }
  const seen = new Set<string>();
  containers.forEach((c, i) => {
    const p = `${path}.containers[${i}]`;
    if (!c.name) errs.push({ type: 'Required', field: `${p}.name` });
    else {
      errs.push(...validateDnsLabelField(c.name, `${p}.name`));
      if (seen.has(c.name)) errs.push({ type: 'Duplicate', field: `${p}.name`, value: c.name });
      seen.add(c.name);
    }
    if (!c.image) errs.push({ type: 'Required', field: `${p}.image` });
    (c.ports ?? []).forEach((port, j) => {
      if (!Number.isInteger(port.containerPort) || port.containerPort < 1 || port.containerPort > 65535) {
        errs.push({
          type: 'Invalid',
          field: `${p}.ports[${j}].containerPort`,
          value: port.containerPort,
          detail: 'must be between 1 and 65535, inclusive',
        });
      }
    });
    if (c.imagePullPolicy && !['Always', 'IfNotPresent', 'Never'].includes(c.imagePullPolicy)) {
      errs.push({
        type: 'Unsupported',
        field: `${p}.imagePullPolicy`,
        value: c.imagePullPolicy,
        supported: ['Always', 'IfNotPresent', 'Never'],
      });
    }
    (c.env ?? []).forEach((e, j) => {
      if (!e.name) errs.push({ type: 'Required', field: `${p}.env[${j}].name` });
    });
  });
  const policy = spec.restartPolicy;
  if (opts.restartAlwaysOnly) {
    if (policy && policy !== 'Always') {
      errs.push({
        type: 'Unsupported',
        field: `${path}.restartPolicy`,
        value: policy,
        supported: ['Always'],
      });
    }
  } else if (policy && !['Always', 'OnFailure', 'Never'].includes(policy)) {
    errs.push({
      type: 'Unsupported',
      field: `${path}.restartPolicy`,
      value: policy,
      supported: ['Always', 'OnFailure', 'Never'],
    });
  }
  return errs;
}

const POD_UPDATE_FORBIDDEN =
  'pod updates may not change fields other than `spec.containers[*].image`,`spec.initContainers[*].image`,`spec.activeDeadlineSeconds`,`spec.tolerations` (only additions to existing tolerations),`spec.terminationGracePeriodSeconds` (allow it to be set to 1 if it was previously negative)';

export function validatePod(obj: KubeObject, old?: KubeObject): FieldError[] {
  if (obj.kind !== 'Pod') return [];
  const errs = [...validateMeta(obj.metadata), ...validatePodSpec(obj.spec, 'spec')];
  if (old && old.kind === 'Pod' && errs.length === 0) {
    // Only container images (and a few fields we don't model) may change.
    const strip = (s: PodSpec) => ({
      ...s,
      containers: s.containers.map((c) => ({ ...c, image: '' })),
      tolerations: undefined,
      activeDeadlineSeconds: undefined,
    });
    if (canonicalJson(strip(obj.spec)) !== canonicalJson(strip(old.spec))) {
      errs.push({ type: 'Forbidden', field: 'spec', detail: POD_UPDATE_FORBIDDEN });
    }
  }
  return errs;
}
