import type { KubeObject, SimState } from '../types';
import { defaultPodSpec } from './pod';

export function defaultDeployment(_state: SimState, obj: KubeObject): void {
  if (obj.kind !== 'Deployment') return;
  const s = obj.spec;
  s.replicas ??= 1;
  s.revisionHistoryLimit ??= 10;
  s.progressDeadlineSeconds ??= 600;
  // `strategy: {}` (what `kubectl create deployment` sends) gets the defaults too.
  const strategy = { ...s.strategy, type: s.strategy?.type ?? 'RollingUpdate' };
  if (strategy.type === 'RollingUpdate') {
    strategy.rollingUpdate = { maxSurge: '25%', maxUnavailable: '25%', ...strategy.rollingUpdate };
  }
  s.strategy = strategy;
  s.template.metadata ??= {};
  s.template.spec = defaultPodSpecForTemplate(s.template.spec);
  obj.metadata.generation = 1;
  obj.status = {};
}

export function defaultReplicaSet(_state: SimState, obj: KubeObject): void {
  if (obj.kind !== 'ReplicaSet') return;
  obj.spec.replicas ??= 1;
  obj.spec.template.metadata ??= {};
  obj.spec.template.spec = defaultPodSpecForTemplate(obj.spec.template.spec);
  obj.metadata.generation = 1;
  obj.status = { replicas: 0 };
}

/**
 * Templates get the API defaults of a pod spec, but not what admission adds
 * when a real pod is created (service account, priority, preemption policy,
 * service links, default tolerations).
 */
function defaultPodSpecForTemplate(spec: Parameters<typeof defaultPodSpec>[0]) {
  const d = defaultPodSpec(spec);
  for (const k of [
    'tolerations',
    'serviceAccountName',
    'priority',
    'preemptionPolicy',
    'enableServiceLinks',
  ] as const) {
    if (spec[k] === undefined) delete d[k];
    else (d as unknown as Record<string, unknown>)[k] = spec[k];
  }
  return d;
}
