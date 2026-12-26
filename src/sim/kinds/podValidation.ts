// Pod validation with the API server's field paths and wording.

import { canonicalJson } from '../names';
import type { KubeObject, PodSpec, Volume } from '../types';
import { type FieldError, validateDnsLabelField, validateMeta } from './validation';

const VOLUME_SOURCES = [
  'configMap',
  'secret',
  'emptyDir',
  'persistentVolumeClaim',
  'hostPath',
  'projected',
  'downwardAPI',
  'csi',
  'nfs',
  'ephemeral',
  'image',
];

/** Volume names, sources and duplicates; returns the set of valid names. */
function validateVolumes(volumes: Volume[] | undefined, path: string, errs: FieldError[]): Set<string> {
  const names = new Set<string>();
  (volumes ?? []).forEach((v, i) => {
    const p = `${path}.volumes[${i}]`;
    if (!v.name) errs.push({ type: 'Required', field: `${p}.name` });
    else {
      errs.push(...validateDnsLabelField(v.name, `${p}.name`));
      if (names.has(v.name)) errs.push({ type: 'Duplicate', field: `${p}.name`, value: v.name });
      names.add(v.name);
    }
    const sources = VOLUME_SOURCES.filter((k) => (v as unknown as Record<string, unknown>)[k] !== undefined);
    if (sources.length === 0) {
      errs.push({ type: 'Required', field: p, detail: 'must specify a volume type' });
    } else if (sources.length > 1) {
      errs.push({
        type: 'Forbidden',
        field: `${p}.${sources[1]}`,
        detail: 'may not specify more than 1 volume type',
      });
    }
    if (v.configMap && !v.configMap.name) errs.push({ type: 'Required', field: `${p}.configMap.name` });
    if (v.secret && !v.secret.secretName) errs.push({ type: 'Required', field: `${p}.secret.secretName` });
  });
  return names;
}

export function validatePodSpec(
  spec: PodSpec | undefined,
  path: string,
  opts: { restartAlwaysOnly?: boolean } = {},
): FieldError[] {
  const errs: FieldError[] = [];
  const volumeNames = validateVolumes(spec?.volumes, path, errs);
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
    (c.volumeMounts ?? []).forEach((m, j) => {
      const mp = `${p}.volumeMounts[${j}]`;
      if (!m.name) errs.push({ type: 'Required', field: `${mp}.name` });
      else if (!volumeNames.has(m.name)) errs.push({ type: 'NotFound', field: `${mp}.name`, value: m.name });
      if (!m.mountPath) errs.push({ type: 'Required', field: `${mp}.mountPath` });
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
