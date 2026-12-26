// Building a fresh simulated cluster.

import { defaultImages } from './images';
import { randomUid } from './names';
import { seedRng } from './rng';
import { recordEvent, refOf } from './events';
import { getObject, putObject } from './store';
import type { ClusterConfig, ImageInfo, Node, ObjectRef, SimState } from './types';

export const KUBERNETES_VERSION = 'v1.38.0';

export interface NodeSpecInput {
  name: string;
  /** CPU cores (allocatable). Default 4. */
  cpu?: number;
  /** Memory in Mi (allocatable). Default 8192. */
  memoryMi?: number;
  /** Max pods. Default 110 (the kubelet default). */
  maxPods?: number;
  labels?: Record<string, string>;
  /** Control-plane nodes carry the NoSchedule taint, like kubeadm/kind. */
  controlPlane?: boolean;
  /** Images already present on the node. */
  images?: string[];
}

export interface CreateStateOptions {
  seed?: string | number;
  /** Worker and control-plane nodes. Default: three workers. */
  nodes?: NodeSpecInput[];
  /** Extra images for the registry (lesson-specific apps). */
  images?: ImageInfo[];
  config?: Partial<ClusterConfig>;
  /** Start the clock at this sim time (seconds). */
  time?: number;
  /** Files in the learner's working directory. */
  files?: Record<string, string>;
}

export const DEFAULT_CONFIG: ClusterConfig = {
  nodeMonitorGracePeriodSeconds: 50,
  defaultTolerationSeconds: 300,
  maxBackoffSeconds: 300,
  imagePullSeconds: 4,
  kubernetesVersion: KUBERNETES_VERSION,
};

export const DEFAULT_NODES: NodeSpecInput[] = [{ name: 'node-1' }, { name: 'node-2' }, { name: 'node-3' }];

/** A new state starts as a freshly created cluster: nodes joined this many seconds ago. */
export const CLUSTER_AGE_SECONDS = 300;

/** API server address when no control-plane node is modelled (the control plane runs outside the cluster). */
const EXTERNAL_API_SERVER_IP = '172.18.0.100';

export function createState(options: CreateStateOptions = {}): SimState {
  const state: SimState = {
    resourceVersion: 1000,
    time: options.time ?? 0,
    tick: 0,
    rng: seedRng(options.seed ?? 'kubegame'),
    objects: {},
    podRuntime: {},
    nodeRuntime: {},
    images: {},
    log: [],
    config: { ...DEFAULT_CONFIG, ...options.config },
    counters: { clusterIP: 0, nodePort: 0, eventSeq: 0 },
    files: { ...options.files },
  };
  for (const img of [...defaultImages(), ...(options.images ?? [])]) state.images[img.ref] = img;
  const nodes = options.nodes ?? DEFAULT_NODES;
  nodes.forEach((n, i) => addNode(state, n, i));
  nodes.forEach((n, i) => recordNodeStartup(state, n, i));
  const controlPlane = nodes.findIndex((n) => n.controlPlane);
  const apiServerIP = controlPlane >= 0 ? nodeInternalIP(controlPlane) : EXTERNAL_API_SERVER_IP;
  // The default/kubernetes Service exists in every cluster.
  putObject(state, {
    apiVersion: 'v1',
    kind: 'Service',
    metadata: {
      name: 'kubernetes',
      namespace: 'default',
      uid: randomUid(state.rng),
      resourceVersion: '0',
      creationTimestamp: state.time - CLUSTER_AGE_SECONDS,
      labels: { component: 'apiserver', provider: 'kubernetes' },
    },
    spec: {
      type: 'ClusterIP',
      clusterIP: '10.96.0.1',
      clusterIPs: ['10.96.0.1'],
      ports: [{ name: 'https', protocol: 'TCP', port: 443, targetPort: 6443 }],
      sessionAffinity: 'None',
      ipFamilies: ['IPv4'],
      ipFamilyPolicy: 'SingleStack',
      internalTrafficPolicy: 'Cluster',
    },
    status: { loadBalancer: {} },
  });
  addApiServerEndpoints(state, apiServerIP);
  return state;
}

function nodeInternalIP(index: number): string {
  return `172.18.0.${index + 2}`;
}

/** Endpoints and EndpointSlice of the default/kubernetes Service (maintained by the API server itself). */
function addApiServerEndpoints(state: SimState, ip: string): void {
  const meta = (labels: Record<string, string>) => ({
    name: 'kubernetes',
    namespace: 'default',
    uid: randomUid(state.rng),
    resourceVersion: '0',
    creationTimestamp: state.time - CLUSTER_AGE_SECONDS,
    labels,
  });
  putObject(state, {
    apiVersion: 'v1',
    kind: 'Endpoints',
    metadata: meta({ 'endpointslice.kubernetes.io/skip-mirror': 'true' }),
    subsets: [{ addresses: [{ ip }], ports: [{ name: 'https', port: 6443, protocol: 'TCP' }] }],
  });
  putObject(state, {
    apiVersion: 'discovery.k8s.io/v1',
    kind: 'EndpointSlice',
    metadata: { ...meta({ 'kubernetes.io/service-name': 'kubernetes' }), generation: 1 },
    addressType: 'IPv4',
    endpoints: [{ addresses: [ip], conditions: { ready: true, serving: true, terminating: false } }],
    ports: [{ name: 'https', port: 6443, protocol: 'TCP' }],
  });
}

/**
 * The events a node produces while joining (as on a fresh kind cluster).
 * The kubelet's first events are recorded before the Node object exists, so
 * they reference the node by name only and `describe node` doesn't list them.
 */
function recordNodeStartup(state: SimState, input: NodeSpecInput, index: number): void {
  const node = getObject(state, 'Node', input.name);
  if (!node) return;
  const name = input.name;
  const created = node.metadata.creationTimestamp;
  const byName: ObjectRef = { kind: 'Node', name, uid: name };
  const real = refOf(node);
  const kubelet = (reason: string, message: string, object = byName) =>
    ({ component: 'kubelet', object, reason, message, host: name }) as const;
  const pressure = ['NodeHasSufficientMemory', 'NodeHasNoDiskPressure', 'NodeHasSufficientPID'].map((r) =>
    kubelet(r, `Node ${name} status is now: ${r}`),
  );
  const allocatable = kubelet('NodeAllocatableEnforced', 'Updated Node Allocatable limit across pods');
  const registered = {
    component: 'node-lifecycle-controller',
    object: real,
    reason: 'RegisteredNode',
    message: `Node ${name} event: Registered Node ${name} in Controller`,
  } as const;
  const proxy = {
    component: 'kube-proxy',
    object: byName,
    reason: 'Starting',
    message: '',
    host: name,
  } as const;
  const ready = kubelet('NodeReady', `Node ${name} status is now: NodeReady`, real);
  // Order as seen on a fresh kind cluster: the control plane starts first and
  // registers before kube-proxy runs; workers join once it is up.
  const events: [number, Parameters<typeof recordEvent>[1]][] = input.controlPlane
    ? [
        [0, kubelet('Starting', 'Starting kubelet.')],
        [0, allocatable],
        ...pressure.map((e) => [0, e] as [number, typeof e]),
        [5, registered],
        [8, proxy],
        [15, ready],
      ]
    : [
        ...pressure.map((e) => [20 + index, e] as [number, typeof e]),
        [20 + index, allocatable],
        [23 + index, proxy],
        [25 + index, registered],
        [35 + index, ready],
      ];
  const now = state.time;
  for (const [offset, ev] of events) {
    state.time = created + offset;
    recordEvent(state, { ...ev, explain: ev.message || `kube-proxy on ${name} started` });
  }
  state.time = now;
}

export function addNode(state: SimState, input: NodeSpecInput, index: number): Node {
  const cpu = input.cpu ?? 4;
  const memoryMi = input.memoryMi ?? 8192;
  const maxPods = input.maxPods ?? 110;
  const internalIP = nodeInternalIP(index);
  const created = state.time - CLUSTER_AGE_SECONDS;
  const node: Node = {
    apiVersion: 'v1',
    kind: 'Node',
    metadata: {
      name: input.name,
      uid: randomUid(state.rng),
      resourceVersion: '0',
      creationTimestamp: created,
      annotations: {
        'node.alpha.kubernetes.io/ttl': '0',
        'volumes.kubernetes.io/controller-managed-attach-detach': 'true',
      },
      labels: {
        'beta.kubernetes.io/arch': 'amd64',
        'beta.kubernetes.io/os': 'linux',
        'kubernetes.io/arch': 'amd64',
        'kubernetes.io/hostname': input.name,
        'kubernetes.io/os': 'linux',
        ...(input.controlPlane
          ? {
              'node-role.kubernetes.io/control-plane': '',
              'node.kubernetes.io/exclude-from-external-load-balancers': '',
            }
          : {}),
        ...input.labels,
      },
    },
    spec: {
      podCIDR: `10.244.${index}.0/24`,
      ...(input.controlPlane
        ? { taints: [{ key: 'node-role.kubernetes.io/control-plane', effect: 'NoSchedule' as const }] }
        : {}),
    },
    status: {
      capacity: { cpu: String(cpu), memory: `${memoryMi * 1024}Ki`, pods: String(maxPods) },
      allocatable: { cpu: String(cpu), memory: `${memoryMi * 1024}Ki`, pods: String(maxPods) },
      conditions: [
        cond(
          'MemoryPressure',
          'False',
          'KubeletHasSufficientMemory',
          'kubelet has sufficient memory available',
          created,
        ),
        cond('DiskPressure', 'False', 'KubeletHasNoDiskPressure', 'kubelet has no disk pressure', created),
        cond(
          'PIDPressure',
          'False',
          'KubeletHasSufficientPID',
          'kubelet has sufficient PID available',
          created,
        ),
        cond('Ready', 'True', 'KubeletReady', 'kubelet is posting ready status', created),
      ],
      addresses: [
        { type: 'InternalIP', address: internalIP },
        { type: 'Hostname', address: input.name },
      ],
      nodeInfo: {
        kubeletVersion: state.config.kubernetesVersion,
        containerRuntimeVersion: 'containerd://2.3.4',
        osImage: 'Debian GNU/Linux 13 (trixie)',
        kernelVersion: '6.8.0-117-generic',
        operatingSystem: 'linux',
        architecture: 'amd64',
      },
    },
  };
  putObject(state, node);
  state.nodeRuntime[input.name] = {
    up: true,
    lastHeartbeat: state.time,
    images: [...(input.images ?? [])],
    nextPodIP: 2,
  };
  return node;
}

function cond(
  type: Node['status']['conditions'][number]['type'],
  status: 'True' | 'False',
  reason: string,
  message: string,
  t: number,
) {
  return { type, status, reason, message, lastHeartbeatTime: t, lastTransitionTime: t };
}
