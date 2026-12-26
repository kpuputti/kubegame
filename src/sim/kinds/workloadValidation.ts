// Deployment and ReplicaSet validation.

import { canonicalJson } from '../names';
import { formatSelector, matchesSelector } from '../selectors';
import type { KubeObject, LabelSelector } from '../types';
import { validatePodSpec } from './podValidation';
import { type FieldError, validateLabels, validateMeta } from './validation';

/** The selector as the API server prints it in an immutable-field error (JSON, matchExpressions omitted when empty). */
function selectorJson(sel: LabelSelector): string {
  // Go struct field order: matchLabels, then matchExpressions.
  const parts: string[] = [];
  if (sel.matchLabels && Object.keys(sel.matchLabels).length) {
    parts.push(`"matchLabels":${canonicalJson(sel.matchLabels)}`);
  }
  if (sel.matchExpressions?.length) {
    const exprs = sel.matchExpressions.map(
      (e) =>
        `{"key":${JSON.stringify(e.key)},"operator":${JSON.stringify(e.operator)}${e.values ? `,"values":${JSON.stringify(e.values)}` : ''}}`,
    );
    parts.push(`"matchExpressions":[${exprs.join(',')}]`);
  }
  return `{${parts.join(',')}}`;
}

function validateWorkload(
  obj: Extract<KubeObject, { kind: 'Deployment' | 'ReplicaSet' }>,
  old: KubeObject | undefined,
): FieldError[] {
  const errs = validateMeta(obj.metadata);
  const spec = obj.spec;
  if (spec.replicas !== undefined && spec.replicas < 0) {
    errs.push({
      type: 'Invalid',
      field: 'spec.replicas',
      value: spec.replicas,
      detail: 'must be greater than or equal to 0',
    });
  }
  const sel = spec.selector;
  const empty =
    !sel || (Object.keys(sel.matchLabels ?? {}).length === 0 && !(sel.matchExpressions ?? []).length);
  if (empty) errs.push({ type: 'Required', field: 'spec.selector' });
  else errs.push(...validateLabels(sel.matchLabels, 'spec.selector.matchLabels'));
  const tmplLabels = spec.template?.metadata?.labels;
  errs.push(...validateLabels(tmplLabels, 'spec.template.metadata.labels'));
  if (empty || !matchesSelector(tmplLabels, sel)) {
    errs.push({
      type: 'Invalid',
      field: 'spec.template.metadata.labels',
      value: tmplLabels ?? {},
      detail: '`selector` does not match template `labels`',
    });
  }
  errs.push(...validatePodSpec(spec.template?.spec, 'spec.template.spec', { restartAlwaysOnly: true }));
  if (obj.kind === 'Deployment' && obj.spec.strategy?.type === 'RollingUpdate') {
    const ru = obj.spec.strategy.rollingUpdate;
    const zero = (v: unknown) => v === 0 || v === '0%' || v === '0';
    if (ru && zero(ru.maxSurge) && zero(ru.maxUnavailable)) {
      errs.push({
        type: 'Invalid',
        field: 'spec.strategy.rollingUpdate.maxUnavailable',
        value: ru.maxUnavailable,
        detail: 'may not be 0 when `maxSurge` is 0',
      });
    }
  }
  if (
    obj.kind === 'Deployment' &&
    obj.spec.strategy?.type === 'Recreate' &&
    obj.spec.strategy.rollingUpdate
  ) {
    errs.push({
      type: 'Forbidden',
      field: 'spec.strategy.rollingUpdate',
      detail: "may not be specified when strategy `type` is 'Recreate'",
    });
  }
  if (old && (old.kind === 'Deployment' || old.kind === 'ReplicaSet') && !empty) {
    if (canonicalJson(old.spec.selector) !== canonicalJson(sel)) {
      // Selectors of apps/v1 workloads can't change after creation.
      return [
        {
          type: 'Invalid',
          field: 'spec.selector',
          value: { __go: selectorJson(sel) },
          detail: 'field is immutable',
        },
        ...errs,
      ];
    }
  }
  return errs;
}

export function validateDeployment(obj: KubeObject, old?: KubeObject): FieldError[] {
  return obj.kind === 'Deployment' ? validateWorkload(obj, old) : [];
}

export function validateReplicaSet(obj: KubeObject, old?: KubeObject): FieldError[] {
  return obj.kind === 'ReplicaSet' ? validateWorkload(obj, old) : [];
}

export { formatSelector };
