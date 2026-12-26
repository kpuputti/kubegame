// Garbage collector: deletes dependents whose owners are gone (background
// cascading deletion). Deleting a Deployment removes its ReplicaSets on the
// next tick, and their pods the tick after that.

import { logSim, refOf } from '../events';
import { removeObject } from '../store';
import type { KubeObject, SimState } from '../types';
import { markPodForDeletion } from './replicaset';

export function runGarbageCollector(state: SimState): void {
  const uids = new Set(Object.values(state.objects).map((o) => o.metadata.uid));
  for (const obj of Object.values(state.objects) as KubeObject[]) {
    const owners = obj.metadata.ownerReferences;
    if (!owners?.length) continue;
    if (owners.some((o) => uids.has(o.uid))) continue;
    if (obj.kind === 'Pod') {
      if (obj.metadata.deletionTimestamp !== undefined) continue;
      markPodForDeletion(state, obj);
    } else {
      removeObject(state, obj);
    }
    logSim(state, {
      component: 'garbage-collector',
      reason: 'OwnerGone',
      object: refOf(obj),
      message: `Garbage collector: ${obj.kind} ${obj.metadata.name} belonged to ${owners[0]!.kind} ${owners[0]!.name}, which no longer exists; deleting it`,
    });
  }
}
