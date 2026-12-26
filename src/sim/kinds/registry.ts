// The one place resource kinds are registered. Adding a kind = add its type
// (types.ts), defaults + validator + schema (files in this folder), an
// optional controller (controllers/), printers (src/cli/kubectl/printers)
// and diagram rendering (src/ui/diagram), then register it here.

import type { Kind, KubeObject, SimState } from '../types';
import { defaultDeployment, defaultReplicaSet } from './workloadDefaults';
import { defaultPod } from './podDefaults';
import { defaultService } from './serviceDefaults';
import { validateDeployment, validateReplicaSet } from './workloadValidation';
import { validatePod } from './podValidation';
import { validateService } from './serviceValidation';
import type { FieldError } from './validation';

export interface KindInfo {
  kind: Kind;
  apiVersion: string;
  /** API group ('' for core). */
  group: string;
  plural: string;
  singular: string;
  shortNames: string[];
  namespaced: boolean;
  /** Can learners create it with apply/create? */
  creatable: boolean;
  /** Fill in server-side defaults on create. Mutates obj. */
  defaults?: (state: SimState, obj: KubeObject) => void;
  /** Validate a new object (or an update when `old` is given). */
  validate?: (obj: KubeObject, old?: KubeObject) => FieldError[];
}

export const KINDS: KindInfo[] = [
  {
    kind: 'Pod',
    apiVersion: 'v1',
    group: '',
    plural: 'pods',
    singular: 'pod',
    shortNames: ['po'],
    namespaced: true,
    creatable: true,
    defaults: defaultPod,
    validate: validatePod,
  },
  {
    kind: 'Deployment',
    apiVersion: 'apps/v1',
    group: 'apps',
    plural: 'deployments',
    singular: 'deployment',
    shortNames: ['deploy'],
    namespaced: true,
    creatable: true,
    defaults: defaultDeployment,
    validate: validateDeployment,
  },
  {
    kind: 'ReplicaSet',
    apiVersion: 'apps/v1',
    group: 'apps',
    plural: 'replicasets',
    singular: 'replicaset',
    shortNames: ['rs'],
    namespaced: true,
    creatable: true,
    defaults: defaultReplicaSet,
    validate: validateReplicaSet,
  },
  {
    kind: 'Service',
    apiVersion: 'v1',
    group: '',
    plural: 'services',
    singular: 'service',
    shortNames: ['svc'],
    namespaced: true,
    creatable: true,
    defaults: defaultService,
    validate: validateService,
  },
  {
    kind: 'Endpoints',
    apiVersion: 'v1',
    group: '',
    plural: 'endpoints',
    singular: 'endpoints',
    shortNames: ['ep'],
    namespaced: true,
    creatable: false,
  },
  {
    kind: 'EndpointSlice',
    apiVersion: 'discovery.k8s.io/v1',
    group: 'discovery.k8s.io',
    plural: 'endpointslices',
    singular: 'endpointslice',
    shortNames: [],
    namespaced: true,
    creatable: false,
  },
  {
    kind: 'Node',
    apiVersion: 'v1',
    group: '',
    plural: 'nodes',
    singular: 'node',
    shortNames: ['no'],
    namespaced: false,
    creatable: false,
  },
  {
    kind: 'Event',
    apiVersion: 'v1',
    group: '',
    plural: 'events',
    singular: 'event',
    shortNames: ['ev'],
    namespaced: true,
    creatable: false,
  },
];

/** Real kinds that exist in Kubernetes but not (yet) in the simulator. */
export const KNOWN_UNSUPPORTED_RESOURCES: Record<string, string> = {
  configmaps: 'ConfigMap',
  configmap: 'ConfigMap',
  cm: 'ConfigMap',
  secrets: 'Secret',
  secret: 'Secret',
  namespaces: 'Namespace',
  namespace: 'Namespace',
  ns: 'Namespace',
  ingresses: 'Ingress',
  ingress: 'Ingress',
  ing: 'Ingress',
  jobs: 'Job',
  job: 'Job',
  cronjobs: 'CronJob',
  cronjob: 'CronJob',
  cj: 'CronJob',
  statefulsets: 'StatefulSet',
  statefulset: 'StatefulSet',
  sts: 'StatefulSet',
  daemonsets: 'DaemonSet',
  daemonset: 'DaemonSet',
  ds: 'DaemonSet',
  persistentvolumeclaims: 'PersistentVolumeClaim',
  pvc: 'PersistentVolumeClaim',
  persistentvolumes: 'PersistentVolume',
  pv: 'PersistentVolume',
  serviceaccounts: 'ServiceAccount',
  sa: 'ServiceAccount',
  horizontalpodautoscalers: 'HorizontalPodAutoscaler',
  hpa: 'HorizontalPodAutoscaler',
  roles: 'Role',
  rolebindings: 'RoleBinding',
  clusterroles: 'ClusterRole',
  clusterrolebindings: 'ClusterRoleBinding',
  networkpolicies: 'NetworkPolicy',
  netpol: 'NetworkPolicy',
};

export function kindInfo(kind: string): KindInfo | undefined {
  return KINDS.find((k) => k.kind === kind);
}

/**
 * Resolve what a learner typed (`po`, `pods`, `deployment.apps`,
 * `Deployment`) to a kind.
 */
export function resolveResource(typed: string): KindInfo | undefined {
  const t = typed.toLowerCase();
  return KINDS.find(
    (k) =>
      k.plural === t ||
      k.singular === t ||
      k.kind.toLowerCase() === t ||
      k.shortNames.includes(t) ||
      (k.group && (t === `${k.plural}.${k.group}` || t === `${k.singular}.${k.group}`)),
  );
}

/** "pods", "deployments.apps": the resource name used in API error messages. */
export function qualifiedResource(info: KindInfo): string {
  return info.group ? `${info.plural}.${info.group}` : info.plural;
}

/** "pod/web", "deployment.apps/web": how kubectl names an object in success messages. */
export function objectName(info: KindInfo, name: string): string {
  return `${info.group ? `${info.singular}.${info.group}` : info.singular}/${name}`;
}
