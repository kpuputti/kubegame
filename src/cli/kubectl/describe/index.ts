// Describers by kind. Adding a kind: write a describer and register it here.

import type { Kind, KubeObject, SimState } from '../../../sim/types';
import { describeEndpoints, describeService } from './network';
import { describeNode } from './node';
import { describePod } from './pod';
import { describeDeployment, describeReplicaSet } from './workloads';

type Describer = (state: SimState, obj: KubeObject) => string;

export const DESCRIBERS: Partial<Record<Kind, Describer>> = {
  Pod: (s, o) => describePod(s, o as Extract<KubeObject, { kind: 'Pod' }>),
  Deployment: (s, o) => describeDeployment(s, o as Extract<KubeObject, { kind: 'Deployment' }>),
  ReplicaSet: (s, o) => describeReplicaSet(s, o as Extract<KubeObject, { kind: 'ReplicaSet' }>),
  Service: (s, o) => describeService(s, o as Extract<KubeObject, { kind: 'Service' }>),
  Endpoints: (s, o) => describeEndpoints(s, o as Extract<KubeObject, { kind: 'Endpoints' }>),
  Node: (s, o) => describeNode(s, o as Extract<KubeObject, { kind: 'Node' }>),
};
