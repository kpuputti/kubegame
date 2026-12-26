// Core types for the Kubernetes simulator. Objects mirror the real API shape
// (apiVersion/kind/metadata/spec/status) so printers and `-o yaml` look real.
// Only the fields the simulator models are typed; see docs/SIMPLIFICATIONS.md.

import type { DockerState } from './docker/types';

export type Labels = Record<string, string>;

export interface OwnerReference {
  apiVersion: string;
  kind: string;
  name: string;
  uid: string;
  controller?: boolean;
  blockOwnerDeletion?: boolean;
}

export interface ObjectMeta {
  name: string;
  namespace?: string;
  uid: string;
  resourceVersion: string;
  generation?: number;
  /** Sim time in seconds since the sim epoch. Printed as RFC 3339. */
  creationTimestamp: number;
  deletionTimestamp?: number;
  deletionGracePeriodSeconds?: number;
  labels?: Labels;
  annotations?: Record<string, string>;
  ownerReferences?: OwnerReference[];
  generateName?: string;
  finalizers?: string[];
}

export interface KubeObjectBase<K extends string, Spec, Status> {
  apiVersion: string;
  kind: K;
  metadata: ObjectMeta;
  spec: Spec;
  status: Status;
}

// ---- Pods -------------------------------------------------------------------

export interface ContainerPort {
  containerPort: number;
  name?: string;
  protocol?: 'TCP' | 'UDP' | 'SCTP';
}

export interface EnvVar {
  name: string;
  value?: string;
}

export interface ResourceRequirements {
  requests?: { cpu?: string; memory?: string };
  limits?: { cpu?: string; memory?: string };
}

export interface Container {
  name: string;
  image: string;
  command?: string[];
  args?: string[];
  ports?: ContainerPort[];
  env?: EnvVar[];
  resources?: ResourceRequirements;
  imagePullPolicy?: 'Always' | 'IfNotPresent' | 'Never';
  terminationMessagePath?: string;
  terminationMessagePolicy?: string;
  volumeMounts?: VolumeMount[];
}

export interface VolumeMount {
  name: string;
  mountPath: string;
  readOnly?: boolean;
  subPath?: string;
}

/**
 * A pod volume. Only these sources are modelled; other real sources are
 * stored as given (and mount without effect).
 */
export interface Volume {
  name: string;
  configMap?: { name?: string; optional?: boolean };
  secret?: { secretName?: string; optional?: boolean };
  emptyDir?: { medium?: string; sizeLimit?: string };
}

export interface Toleration {
  key?: string;
  operator?: 'Exists' | 'Equal';
  value?: string;
  effect?: 'NoSchedule' | 'PreferNoSchedule' | 'NoExecute';
  tolerationSeconds?: number;
}

export interface PodSpec {
  containers: Container[];
  restartPolicy?: 'Always' | 'OnFailure' | 'Never';
  terminationGracePeriodSeconds?: number;
  nodeName?: string;
  nodeSelector?: Labels;
  dnsPolicy?: string;
  schedulerName?: string;
  serviceAccountName?: string;
  securityContext?: Record<string, never>;
  enableServiceLinks?: boolean;
  preemptionPolicy?: string;
  priority?: number;
  tolerations?: Toleration[];
  volumes?: Volume[];
}

export interface ContainerStateWaiting {
  reason: string;
  message?: string;
}
export interface ContainerStateRunning {
  startedAt: number;
}
export interface ContainerStateTerminated {
  exitCode: number;
  reason: string;
  startedAt: number;
  finishedAt: number;
  message?: string;
  containerID?: string;
}
export interface ContainerState {
  waiting?: ContainerStateWaiting;
  running?: ContainerStateRunning;
  terminated?: ContainerStateTerminated;
}

export interface ContainerStatus {
  name: string;
  image: string;
  imageID: string;
  containerID?: string;
  ready: boolean;
  started: boolean;
  restartCount: number;
  state: ContainerState;
  lastState: ContainerState;
}

export type ConditionStatus = 'True' | 'False' | 'Unknown';

export interface PodCondition {
  type: 'PodReadyToStartContainers' | 'Initialized' | 'Ready' | 'ContainersReady' | 'PodScheduled';
  status: ConditionStatus;
  lastTransitionTime: number;
  reason?: string;
  message?: string;
}

export type PodPhase = 'Pending' | 'Running' | 'Succeeded' | 'Failed' | 'Unknown';

export interface PodStatus {
  phase: PodPhase;
  conditions?: PodCondition[];
  hostIP?: string;
  podIP?: string;
  startTime?: number;
  qosClass?: string;
  containerStatuses?: ContainerStatus[];
  reason?: string;
  message?: string;
}

export type Pod = KubeObjectBase<'Pod', PodSpec, PodStatus>;

// ---- Workloads --------------------------------------------------------------

export interface LabelSelectorRequirement {
  key: string;
  operator: 'In' | 'NotIn' | 'Exists' | 'DoesNotExist';
  values?: string[];
}

export interface LabelSelector {
  matchLabels?: Labels;
  matchExpressions?: LabelSelectorRequirement[];
}

export interface PodTemplateSpec {
  metadata: { labels?: Labels; annotations?: Record<string, string>; creationTimestamp?: null };
  spec: PodSpec;
}

export interface ReplicaSetSpec {
  replicas?: number;
  selector: LabelSelector;
  template: PodTemplateSpec;
  minReadySeconds?: number;
}

export interface ReplicaSetStatus {
  replicas: number;
  fullyLabeledReplicas?: number;
  readyReplicas?: number;
  availableReplicas?: number;
  observedGeneration?: number;
}

export type ReplicaSet = KubeObjectBase<'ReplicaSet', ReplicaSetSpec, ReplicaSetStatus>;

export interface DeploymentStrategy {
  type: 'RollingUpdate' | 'Recreate';
  rollingUpdate?: { maxSurge?: number | string; maxUnavailable?: number | string };
}

export interface DeploymentSpec {
  replicas?: number;
  selector: LabelSelector;
  template: PodTemplateSpec;
  strategy?: DeploymentStrategy;
  revisionHistoryLimit?: number;
  progressDeadlineSeconds?: number;
  minReadySeconds?: number;
  paused?: boolean;
}

export interface DeploymentCondition {
  type: 'Available' | 'Progressing' | 'ReplicaFailure';
  status: ConditionStatus;
  lastUpdateTime: number;
  lastTransitionTime: number;
  reason: string;
  message: string;
}

export interface DeploymentStatus {
  observedGeneration?: number;
  replicas?: number;
  updatedReplicas?: number;
  readyReplicas?: number;
  availableReplicas?: number;
  unavailableReplicas?: number;
  conditions?: DeploymentCondition[];
}

export type Deployment = KubeObjectBase<'Deployment', DeploymentSpec, DeploymentStatus>;

// ---- Services ---------------------------------------------------------------

export interface ServicePort {
  name?: string;
  protocol?: 'TCP' | 'UDP' | 'SCTP';
  port: number;
  targetPort?: number | string;
  nodePort?: number;
}

export interface ServiceSpec {
  type?: 'ClusterIP' | 'NodePort' | 'LoadBalancer';
  selector?: Labels;
  ports: ServicePort[];
  clusterIP?: string;
  clusterIPs?: string[];
  sessionAffinity?: string;
  ipFamilies?: string[];
  ipFamilyPolicy?: string;
  internalTrafficPolicy?: string;
  externalTrafficPolicy?: string;
}

export type Service = KubeObjectBase<'Service', ServiceSpec, { loadBalancer: Record<string, never> }>;

export interface EndpointAddress {
  ip: string;
  nodeName?: string;
  targetRef?: { kind: 'Pod'; name: string; namespace: string; uid: string };
}

export interface EndpointSubset {
  addresses?: EndpointAddress[];
  notReadyAddresses?: EndpointAddress[];
  ports?: { name?: string; port: number; protocol: string }[];
}

/** Endpoints has no spec/status; subsets live at the top level like the real API. */
export interface Endpoints {
  apiVersion: 'v1';
  kind: 'Endpoints';
  metadata: ObjectMeta;
  subsets?: EndpointSubset[];
  spec?: undefined;
  status?: undefined;
}

export interface EndpointSliceEndpoint {
  addresses: string[];
  conditions: { ready: boolean; serving: boolean; terminating: boolean };
  nodeName?: string;
  targetRef?: { kind: 'Pod'; name: string; namespace: string; uid: string };
}

export interface EndpointSlice {
  apiVersion: 'discovery.k8s.io/v1';
  kind: 'EndpointSlice';
  metadata: ObjectMeta;
  addressType: 'IPv4';
  endpoints: EndpointSliceEndpoint[];
  ports: { name: string; port: number; protocol: string }[];
  spec?: undefined;
  status?: undefined;
}

// ---- Nodes ------------------------------------------------------------------

export interface Taint {
  key: string;
  value?: string;
  effect: 'NoSchedule' | 'PreferNoSchedule' | 'NoExecute';
  timeAdded?: number;
}

export interface NodeCondition {
  type: 'Ready' | 'MemoryPressure' | 'DiskPressure' | 'PIDPressure';
  status: ConditionStatus;
  lastHeartbeatTime: number;
  lastTransitionTime: number;
  reason: string;
  message: string;
}

export interface NodeSpec {
  podCIDR?: string;
  unschedulable?: boolean;
  taints?: Taint[];
}

export interface NodeStatus {
  capacity: { cpu: string; memory: string; pods: string };
  allocatable: { cpu: string; memory: string; pods: string };
  conditions: NodeCondition[];
  addresses: { type: 'InternalIP' | 'Hostname'; address: string }[];
  nodeInfo: {
    kubeletVersion: string;
    containerRuntimeVersion: string;
    osImage: string;
    kernelVersion: string;
    operatingSystem: string;
    architecture: string;
  };
  images?: { names: string[]; sizeBytes: number }[];
}

export type Node = KubeObjectBase<'Node', NodeSpec, NodeStatus>;

// ---- Events -----------------------------------------------------------------

export interface ObjectRef {
  kind: string;
  namespace?: string;
  name: string;
  uid?: string;
  fieldPath?: string;
}

/** A Kubernetes Event object (what `kubectl get events` lists). */
export interface KubeEvent {
  apiVersion: 'v1';
  kind: 'Event';
  metadata: ObjectMeta;
  involvedObject: ObjectRef;
  reason: string;
  message: string;
  type: 'Normal' | 'Warning';
  source: { component: string; host?: string };
  count: number;
  firstTimestamp: number;
  lastTimestamp: number;
  spec?: undefined;
  status?: undefined;
}

export type KubeObject =
  Pod | ReplicaSet | Deployment | Service | Endpoints | EndpointSlice | Node | KubeEvent;
export type Kind = KubeObject['kind'];
export type ObjectOfKind<K extends Kind> = Extract<KubeObject, { kind: K }>;

// ---- Sim-only state -----------------------------------------------------------

/** Which simulator component produced a log entry (feeds the reasoning log and control plane animation). */
export type Component =
  | 'kubectl'
  | 'api-server'
  | 'etcd'
  | 'scheduler'
  | 'deployment-controller'
  | 'replicaset-controller'
  | 'endpoint-controller'
  | 'node-lifecycle-controller'
  | 'garbage-collector'
  | 'kubelet'
  | 'kube-proxy'
  | 'docker';

/** One entry in the reasoning log: a component explaining a decision. */
export interface SimEvent {
  /** Sim time (seconds) when it happened. */
  time: number;
  tick: number;
  component: Component;
  /** Short machine-friendly reason, e.g. "SuccessfulCreate". */
  reason: string;
  /** Human-readable explanation, e.g. "ReplicaSet web-7d4f: 2/3 pods, creating 1". */
  message: string;
  type: 'Normal' | 'Warning';
  object?: ObjectRef;
  node?: string;
}

/** What a container does when it runs. Images map to behaviours; see images.ts. */
export interface ContainerBehaviour {
  /** Log lines printed at start. */
  startupLogs: string[];
  /** If set, the process exits this many seconds after starting. */
  exitAfterSeconds?: number;
  exitCode?: number;
  /** Lines printed just before exiting. */
  exitLogs?: string[];
  /** PID 1 that has no SIGTERM handler keeps running until SIGKILL at the end of the grace period. */
  ignoresSigterm?: boolean;
  /** Seconds until the app accepts requests (Ready). Default 0. */
  readyAfterSeconds?: number;
  /** Response body for a request routed to this container (Services). */
  response?: string;
  /** Ports the app listens on. */
  listensOn?: number[];
  /** URL paths that return `response`; other paths get 404. Default: every path. */
  servesPaths?: string[];
  /** The command's output depends on the cluster network (nslookup, wget), resolved when the container starts. */
  usesNetwork?: boolean;
  /** Environment variables the app needs. If one is missing it prints `logs` and exits with code 1. `${NAME}` in startupLogs is replaced by the variable's value. */
  requiresEnv?: { name: string; logs: string[] }[];
  /**
   * The app answers each request by calling another HTTP service at the URL
   * in this environment variable. If that call fails, it answers 502 Bad
   * Gateway with `failure` as the body (`${URL}` is replaced by the URL).
   * With `expects`, an answer whose body doesn't contain that text (say, a
   * web page where the app wanted the API's JSON) counts as a failed call too.
   */
  upstream?: { env: string; failure: string; expects?: string };
}

export interface ImageInfo {
  /** Full reference without registry, e.g. "nginx:1.27". */
  ref: string;
  sizeBytes: number;
  digest: string;
  behaviour: ContainerBehaviour;
}

/** Per-container runtime bookkeeping that the real kubelet keeps outside the API. */
export interface ContainerRuntime {
  /** Log lines of the current and previous container instance. */
  logs: string[];
  previousLogs?: string[];
  /** When the current container process started (sim seconds). */
  startedAt?: number;
  /** Next time the kubelet may try again (image pull or restart backoff). */
  backoffUntil?: number;
  /** Current backoff delay in seconds (doubles up to 300). */
  backoffSeconds?: number;
  /** Image pull in progress: finishes at this time. */
  pullingUntil?: number;
  pullFailures?: number;
  /** The spec image the kubelet last synced; a change restarts the container with the new image. */
  specImage?: string;
  /** The image changed under a running container: count a restart when the new one starts. */
  restartOnStart?: boolean;
  /** Set when a crash is injected by a puzzle. */
  injectedCrash?: { exitCode: number; message?: string };
  /** SIGTERM sent at this time (termination in progress). */
  sigtermAt?: number;
  /** Behaviour fixed when the container started (only for commands that use the network). */
  behaviour?: ContainerBehaviour;
}

export interface PodRuntime {
  containers: Record<string, ContainerRuntime>;
  /** Container created event emitted, start pending until this time. */
  creatingUntil?: number;
  sandboxReady?: boolean;
  /** Volume mount retries (exponential back-off) while a volume can't be set up. */
  mountRetry?: { next: number; delay: number };
}

export interface NodeRuntime {
  /** False when the node was killed: kubelet stops heartbeating. */
  up: boolean;
  lastHeartbeat: number;
  /** Images present on the node. */
  images: string[];
  /** Counter used to hand out pod IPs from the node's podCIDR. */
  nextPodIP: number;
  /** Time the node went NotReady (for eviction). */
  notReadySince?: number;
}

export interface ClusterConfig {
  /** Seconds without heartbeat before the node is marked NotReady. Real default: 50s (v1.32+). */
  nodeMonitorGracePeriodSeconds: number;
  /** Default tolerationSeconds for not-ready/unreachable taints. Real default: 300. */
  defaultTolerationSeconds: number;
  /** Max crash backoff. Real default: 300. */
  maxBackoffSeconds: number;
  /** Seconds for an image pull of an image not on the node. */
  imagePullSeconds: number;
  kubernetesVersion: string;
}

export interface SimState {
  /** Bumped on every write; used for resourceVersion. */
  resourceVersion: number;
  /** Sim time in seconds since the sim epoch. */
  time: number;
  tick: number;
  /** PRNG state (sfc32: four 32-bit words). */
  rng: [number, number, number, number];
  /** API objects keyed by `${kind}/${namespace}/${name}` (namespace empty for cluster-scoped). */
  objects: Record<string, KubeObject>;
  /** Runtime bookkeeping keyed by pod uid. */
  podRuntime: Record<string, PodRuntime>;
  nodeRuntime: Record<string, NodeRuntime>;
  /** Image catalog the "registry" knows about. Images not listed fail to pull. */
  images: Record<string, ImageInfo>;
  /** Reasoning log (most recent last, capped). */
  log: SimEvent[];
  config: ClusterConfig;
  /** Deterministic counters for IP allocation etc. */
  counters: { clusterIP: number; nodePort: number; eventSeq: number };
  /**
   * The learner's working directory: manifests saved from the YAML editor
   * (read by `kubectl apply -f`) and the Docker build context. path → content.
   */
  files: Record<string, string>;
  docker?: DockerState;
  /**
   * Event aggregation bookkeeping (client-go's EventCorrelator): distinct
   * messages seen per source/object/reason within 10 minutes.
   */
  eventCorrelator?: Record<string, EventAggregate>;
}

export interface EventAggregate {
  messages: string[];
  last: number;
  /** Name of the "(combined from similar events)" Event once there is one. */
  combined?: string;
}

export interface ApiError {
  /** The text kubectl would print, e.g. 'Error from server (NotFound): pods "x" not found'. */
  message: string;
  code:
    'NotFound' | 'AlreadyExists' | 'Invalid' | 'BadRequest' | 'Conflict' | 'Forbidden' | 'MethodNotAllowed';
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: ApiError };
