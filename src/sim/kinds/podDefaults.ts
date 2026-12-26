import type { KubeObject, SimState } from '../types';
import { defaultPodSpec, qosClass } from './pod';

export function defaultPod(_state: SimState, obj: KubeObject): void {
  if (obj.kind !== 'Pod') return;
  obj.spec = defaultPodSpec(obj.spec);
  obj.metadata.generation = 1;
  obj.status = { phase: 'Pending', qosClass: qosClass(obj.spec) };
}
