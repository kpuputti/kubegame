// Field schema for the kinds learners write by hand. Used for strict field
// validation ("unknown field"), type checks, `kubectl explain`, and to warn
// about real fields the simulator stores but doesn't act on.
// Descriptions are short paraphrases of the API reference.

export type FieldType =
  'string' | 'integer' | 'boolean' | 'object' | 'array' | 'map' | 'int-or-string' | 'any';

export interface FieldSchema {
  type: FieldType;
  description: string;
  /** Go type name used in "cannot unmarshal" errors, e.g. "int32". */
  goType?: string;
  /** Child fields for objects, or for array items when `items` is 'object'. */
  fields?: Record<string, FieldSchema>;
  /** Element type for arrays/maps. */
  items?: FieldSchema;
  required?: boolean;
  /** A real field the simulator accepts but ignores. */
  unmodeled?: boolean;
  /** Go struct name for objects, used in "Go struct field X.path" errors. */
  goStruct?: string;
}

const str = (description: string, extra: Partial<FieldSchema> = {}): FieldSchema => ({
  type: 'string',
  description,
  ...extra,
});
const int = (description: string, goType = 'int32', extra: Partial<FieldSchema> = {}): FieldSchema => ({
  type: 'integer',
  description,
  goType,
  ...extra,
});
const bool = (description: string, extra: Partial<FieldSchema> = {}): FieldSchema => ({
  type: 'boolean',
  description,
  ...extra,
});
const obj = (
  description: string,
  fields: Record<string, FieldSchema>,
  extra: Partial<FieldSchema> = {},
): FieldSchema => ({ type: 'object', description, fields, ...extra });
const arrOf = (description: string, items: FieldSchema, extra: Partial<FieldSchema> = {}): FieldSchema => ({
  type: 'array',
  description,
  items,
  ...extra,
});
const strMap = (description: string, extra: Partial<FieldSchema> = {}): FieldSchema => ({
  type: 'map',
  description,
  items: { type: 'string', description: '' },
  ...extra,
});
const unmodeled = (type: FieldType, description: string): FieldSchema => ({
  type: type === 'object' ? 'any' : type,
  description,
  unmodeled: true,
});

const objectMeta = obj(
  'Standard object metadata: name, namespace, labels, annotations and fields the system sets.',
  {
    name: str('Name of the object, unique within its namespace for its kind.'),
    generateName: str('Prefix the server uses to generate a unique name when name is empty.'),
    namespace: str('Namespace the object lives in. Defaults to "default".'),
    labels: strMap('Key/value pairs used to organise and select objects (label selectors).'),
    annotations: strMap('Key/value pairs for non-identifying metadata, read by tools and controllers.'),
    uid: str('Unique id the system assigns to the object. Read-only.'),
    resourceVersion: str('Internal version of the object, changes on every write. Read-only.'),
    generation: int('Sequence number for changes to the desired state. Read-only.', 'int64'),
    creationTimestamp: str('When the object was created. Read-only.'),
    deletionTimestamp: str('When the object will be deleted. Read-only.'),
    deletionGracePeriodSeconds: int('Seconds the object has to terminate gracefully. Read-only.', 'int64'),
    ownerReferences: arrOf(
      'Objects this object depends on. Deleting the owner garbage-collects the dependents.',
      obj('A reference to an owner object.', {
        apiVersion: str('API version of the owner.', { required: true }),
        kind: str('Kind of the owner.', { required: true }),
        name: str('Name of the owner.', { required: true }),
        uid: str('UID of the owner.', { required: true }),
        controller: bool('True if the owner is the managing controller.'),
        blockOwnerDeletion: bool('Foreground deletion waits for this dependent.'),
      }),
    ),
    finalizers: arrOf('Must be empty before the object is removed from the registry.', str('')),
    managedFields: unmodeled('array', 'Which field manager owns which fields (server-side apply).'),
  },
  { goStruct: 'ObjectMeta' },
);

const containerPort = obj(
  'A network port the container listens on.',
  {
    containerPort: int('Port number the container listens on (1-65535).', 'int32', { required: true }),
    name: str('Optional name for the port; Services can refer to it by name.'),
    protocol: str('TCP (default), UDP or SCTP.'),
    hostPort: unmodeled('integer', 'Port to expose on the host. Rarely needed.'),
    hostIP: unmodeled('string', 'Host IP to bind the host port to.'),
  },
  { goStruct: 'ContainerPort' },
);

const resourceList = strMap('Amounts of compute resources, e.g. cpu: 250m, memory: 128Mi.');

const container = obj(
  'A single application container in a pod.',
  {
    name: str('Name of the container, unique within the pod (DNS label).', { required: true }),
    image: str('Container image to run, e.g. nginx:1.27.', { required: true }),
    command: arrOf("Entrypoint array; replaces the image's ENTRYPOINT.", str('')),
    args: arrOf("Arguments to the entrypoint; replace the image's CMD.", str('')),
    ports: arrOf('Ports the container exposes. Informational: traffic works without it.', containerPort),
    env: arrOf(
      'Environment variables to set in the container.',
      obj('An environment variable.', {
        name: str('Name of the variable.', { required: true }),
        value: str('Value of the variable.'),
        valueFrom: unmodeled('object', 'Take the value from a ConfigMap, Secret or field.'),
      }),
    ),
    envFrom: unmodeled('array', 'Load all keys of a ConfigMap or Secret as environment variables.'),
    resources: obj('Compute resources the container requests and its limits.', {
      requests: resourceList,
      limits: resourceList,
      claims: unmodeled('array', 'Dynamic resource claims.'),
    }),
    imagePullPolicy: str('Always, IfNotPresent or Never. Defaults to Always for :latest, else IfNotPresent.'),
    workingDir: unmodeled('string', "Container's working directory."),
    volumeMounts: arrOf(
      'Pod volumes to mount into the container filesystem.',
      obj(
        'A volume mounted at a path in the container.',
        {
          name: str('Name of a volume in spec.volumes.', { required: true }),
          mountPath: str('Path in the container where the volume appears.', { required: true }),
          readOnly: bool('Mount read-only. Default false.'),
          subPath: str('Mount only this path inside the volume.'),
          mountPropagation: unmodeled('string', 'How mounts propagate between host and container.'),
          recursiveReadOnly: unmodeled('string', 'Make read-only mounts recursively read-only.'),
          subPathExpr: unmodeled('string', 'Like subPath, with $(VAR) expansion.'),
        },
        { goStruct: 'VolumeMount' },
      ),
    ),
    livenessProbe: unmodeled('object', 'Restart the container when this check fails.'),
    readinessProbe: unmodeled('object', 'Remove the pod from Service endpoints when this check fails.'),
    startupProbe: unmodeled('object', 'Delay other probes until the app has started.'),
    lifecycle: unmodeled('object', 'Hooks run after start and before stop.'),
    securityContext: unmodeled('object', 'Security options for the container.'),
    stdin: unmodeled('boolean', 'Allocate a stdin buffer.'),
    tty: unmodeled('boolean', 'Allocate a TTY.'),
    terminationMessagePath: str('File the container writes its termination message to.'),
    terminationMessagePolicy: str('How the termination message is populated.'),
  },
  { goStruct: 'Container' },
);

const toleration = obj('Allows the pod onto nodes with a matching taint.', {
  key: str('Taint key the toleration applies to.'),
  operator: str('Exists or Equal (default).'),
  value: str('Taint value to match with Equal.'),
  effect: str('NoSchedule, PreferNoSchedule or NoExecute.'),
  tolerationSeconds: int('How long the pod stays bound after a NoExecute taint appears.', 'int64'),
});

export const podSpec = obj(
  'Specification of the desired behaviour of the pod.',
  {
    containers: arrOf('Containers in the pod. At least one is required.', container, { required: true }),
    initContainers: unmodeled('array', 'Containers that run to completion before the app containers start.'),
    restartPolicy: str('Always (default), OnFailure or Never: when the kubelet restarts exited containers.'),
    terminationGracePeriodSeconds: int(
      'Seconds between SIGTERM and SIGKILL when the pod is deleted. Default 30.',
      'int64',
    ),
    nodeName: str('Bind the pod to this node directly, skipping the scheduler.'),
    nodeSelector: strMap('The pod only fits nodes that have all these labels.'),
    tolerations: arrOf('Taints this pod tolerates.', toleration),
    dnsPolicy: str('How DNS is set up for the pod. Default ClusterFirst.'),
    schedulerName: str('Scheduler that places the pod. Default default-scheduler.'),
    serviceAccountName: str('ServiceAccount the pod runs as.'),
    serviceAccount: str('Deprecated alias of serviceAccountName.'),
    securityContext: obj('Pod-level security options.', {}, { unmodeled: true }),
    enableServiceLinks: bool('Inject Service environment variables. Default true.'),
    preemptionPolicy: str('Whether this pod may preempt lower-priority pods.'),
    priority: int('Priority value, set from priorityClassName.'),
    priorityClassName: unmodeled('string', 'Name of the pod priority class.'),
    volumes: arrOf(
      'Volumes that containers in the pod can mount.',
      obj(
        'A named volume. Set exactly one source.',
        {
          name: str('Name of the volume (DNS label), referenced by volumeMounts.', { required: true }),
          configMap: obj('Files from the keys of a ConfigMap.', {
            name: str('Name of the ConfigMap.'),
            optional: bool('Start the pod even if the ConfigMap does not exist.'),
            items: unmodeled('array', 'Only project these keys.'),
            defaultMode: unmodeled('integer', 'File mode bits.'),
          }),
          secret: obj('Files from the keys of a Secret.', {
            secretName: str('Name of the Secret.'),
            optional: bool('Start the pod even if the Secret does not exist.'),
            items: unmodeled('array', 'Only project these keys.'),
            defaultMode: unmodeled('integer', 'File mode bits.'),
          }),
          emptyDir: obj('An empty directory that lives as long as the pod.', {
            medium: str('"" (node disk, default) or Memory.'),
            sizeLimit: str('Maximum size, e.g. 1Gi.'),
          }),
          persistentVolumeClaim: unmodeled('object', 'A PersistentVolumeClaim in the same namespace.'),
          hostPath: unmodeled('object', 'A file or directory on the node.'),
          projected: unmodeled('object', 'Several sources projected into one directory.'),
          downwardAPI: unmodeled('object', 'Pod fields as files.'),
          csi: unmodeled('object', 'A volume provided by a CSI driver.'),
          nfs: unmodeled('object', 'An NFS share.'),
          ephemeral: unmodeled('object', 'A volume provisioned for this pod only.'),
          image: unmodeled('object', 'The contents of an OCI image.'),
        },
        { goStruct: 'Volume' },
      ),
    ),
    affinity: unmodeled('object', 'Node and pod affinity rules for scheduling.'),
    topologySpreadConstraints: unmodeled('array', 'How to spread pods across topology domains.'),
    hostNetwork: unmodeled('boolean', "Use the node's network namespace."),
    hostname: unmodeled('string', 'Hostname of the pod.'),
    subdomain: unmodeled('string', 'Subdomain for the pod hostname.'),
    imagePullSecrets: unmodeled('array', 'Secrets used to pull images from private registries.'),
    activeDeadlineSeconds: unmodeled('integer', 'Seconds the pod may run before it is failed.'),
    automountServiceAccountToken: unmodeled('boolean', 'Mount the service account token.'),
    dnsConfig: unmodeled('object', 'Extra DNS settings.'),
  },
  { goStruct: 'PodSpec' },
);

const labelSelector = obj('A label query over a set of objects.', {
  matchLabels: strMap('Objects must have all these labels.'),
  matchExpressions: arrOf(
    'Set-based requirements (In, NotIn, Exists, DoesNotExist).',
    obj('A selector requirement.', {
      key: str('Label key.', { required: true }),
      operator: str('In, NotIn, Exists or DoesNotExist.', { required: true }),
      values: arrOf('Values for In and NotIn.', str('')),
    }),
  ),
});

const podTemplate = obj('Template for the pods the controller creates.', {
  metadata: objectMeta,
  spec: podSpec,
});

const intOrString = (description: string): FieldSchema => ({ type: 'int-or-string', description });

export interface KindSchema {
  kind: string;
  group: string;
  version: string;
  description: string;
  root: FieldSchema;
}

function kindRoot(kind: string, description: string, spec: FieldSchema, status: FieldSchema): FieldSchema {
  return obj(
    description,
    {
      apiVersion: str('Versioned schema of this object, e.g. v1 or apps/v1.'),
      kind: str('Type of the object, e.g. Pod.'),
      metadata: objectMeta,
      spec,
      status,
    },
    { goStruct: kind },
  );
}

const anyStatus = (d: string) => ({ type: 'any' as const, description: d });

export const SCHEMAS: KindSchema[] = [
  {
    kind: 'Pod',
    group: '',
    version: 'v1',
    description:
      'A pod is a group of one or more containers that share a network address and are scheduled onto a node together.',
    root: kindRoot(
      'Pod',
      'A pod.',
      podSpec,
      anyStatus('Most recently observed status of the pod. Read-only.'),
    ),
  },
  {
    kind: 'Deployment',
    group: 'apps',
    version: 'v1',
    description:
      'A Deployment declares how many replicas of a pod template should run and rolls out changes to it gradually.',
    root: kindRoot(
      'Deployment',
      'A Deployment.',
      obj(
        'Desired state of the Deployment.',
        {
          replicas: int('Number of desired pods. Defaults to 1.'),
          selector: {
            ...labelSelector,
            required: true,
            description:
              'Label selector for the pods this Deployment manages. Must match the template labels and cannot change.',
          },
          template: { ...podTemplate, required: true },
          strategy: obj('How to replace old pods with new ones.', {
            type: str('RollingUpdate (default) or Recreate.'),
            rollingUpdate: obj('Parameters for RollingUpdate.', {
              maxSurge: intOrString(
                'How many pods may exist above the desired count during an update (number or %). Default 25%.',
              ),
              maxUnavailable: intOrString(
                'How many pods may be unavailable during an update (number or %). Default 25%.',
              ),
            }),
          }),
          minReadySeconds: int('Seconds a new pod must be ready before it counts as available.'),
          revisionHistoryLimit: int('Old ReplicaSets to keep for rollback. Default 10.'),
          progressDeadlineSeconds: int(
            'Seconds without progress before the rollout is marked failed. Default 600.',
          ),
          paused: bool('Pause rollouts of template changes.'),
        },
        { goStruct: 'DeploymentSpec' },
      ),
      anyStatus('Most recently observed status of the Deployment. Read-only.'),
    ),
  },
  {
    kind: 'ReplicaSet',
    group: 'apps',
    version: 'v1',
    description:
      'A ReplicaSet keeps a given number of identical pods running. Usually managed by a Deployment.',
    root: kindRoot(
      'ReplicaSet',
      'A ReplicaSet.',
      obj(
        'Desired state of the ReplicaSet.',
        {
          replicas: int('Number of desired pods. Defaults to 1.'),
          selector: { ...labelSelector, required: true },
          template: podTemplate,
          minReadySeconds: int('Seconds a new pod must be ready before it counts as available.'),
        },
        { goStruct: 'ReplicaSetSpec' },
      ),
      anyStatus('Most recently observed status of the ReplicaSet. Read-only.'),
    ),
  },
  {
    kind: 'Service',
    group: '',
    version: 'v1',
    description:
      'A Service gives a set of pods (chosen by a label selector) one stable virtual IP and DNS name, and spreads traffic across them.',
    root: kindRoot(
      'Service',
      'A Service.',
      obj(
        'Desired behaviour of the Service.',
        {
          type: str(
            'ClusterIP (default, reachable inside the cluster), NodePort (also on a port of every node) or LoadBalancer.',
          ),
          selector: strMap('Route traffic to pods with all these labels.'),
          ports: arrOf(
            'Ports the Service exposes.',
            obj(
              'A Service port.',
              {
                name: str('Name of the port; required when there is more than one.'),
                protocol: str('TCP (default), UDP or SCTP.'),
                port: int('Port the Service listens on.', 'int32', { required: true }),
                targetPort: intOrString(
                  'Port (number or container port name) on the pods. Defaults to port.',
                ),
                nodePort: int('Port on every node for NodePort Services (30000-32767). Allocated if empty.'),
                appProtocol: unmodeled('string', 'Application protocol hint.'),
              },
              { goStruct: 'ServicePort' },
            ),
            { required: true },
          ),
          clusterIP: str('Virtual IP of the Service. Allocated automatically; cannot change.'),
          clusterIPs: arrOf('Virtual IPs of the Service (one per IP family).', str('')),
          sessionAffinity: str('None (default) or ClientIP.'),
          ipFamilies: arrOf('IP families of the Service.', str('')),
          ipFamilyPolicy: str('SingleStack, PreferDualStack or RequireDualStack.'),
          internalTrafficPolicy: str('Cluster (default) or Local.'),
          externalTrafficPolicy: str('Cluster (default) or Local, for NodePort and LoadBalancer.'),
          externalName: unmodeled('string', 'DNS name for ExternalName Services.'),
          loadBalancerIP: unmodeled('string', 'Deprecated: requested load balancer IP.'),
        },
        { goStruct: 'ServiceSpec' },
      ),
      anyStatus('Most recently observed status of the Service. Read-only.'),
    ),
  },
];

export function schemaFor(kind: string): KindSchema | undefined {
  return SCHEMAS.find((s) => s.kind === kind);
}

export interface SchemaIssue {
  kind: 'unknown' | 'type' | 'unmodeled';
  /** Dotted path, e.g. "spec.replica" or "spec.template.spec.containers[0].livenessProbe". */
  path: string;
  /** For type errors: the Go struct + field + type parts of the json error. */
  detail?: string;
}

const goTypeName = (f: FieldSchema): string => {
  if (f.goType) return f.goType;
  switch (f.type) {
    case 'string':
      return 'string';
    case 'boolean':
      return 'bool';
    case 'map':
      return 'map[string]string';
    case 'array':
      return 'array';
    default:
      return 'object';
  }
};

const jsType = (v: unknown): string =>
  v === null
    ? 'null'
    : Array.isArray(v)
      ? 'array'
      : typeof v === 'number'
        ? 'number'
        : typeof v === 'boolean'
          ? 'bool'
          : typeof v === 'object'
            ? 'object'
            : 'string';

/** Walk a manifest against the schema; report unknown fields, wrong types and unmodeled fields. */
export function checkSchema(manifest: unknown, kind: string): SchemaIssue[] {
  const schema = schemaFor(kind);
  if (!schema) return [];
  const issues: SchemaIssue[] = [];
  walk(manifest, schema.root, '', '', issues, kind);
  return issues;
}

function walk(
  value: unknown,
  schema: FieldSchema,
  path: string,
  jsonPath: string,
  issues: SchemaIssue[],
  goStruct: string,
): void {
  if (value === null || value === undefined) return;
  if (schema.unmodeled) {
    issues.push({ kind: 'unmodeled', path });
    return;
  }
  const t = jsType(value);
  const mismatch = (expected: string) =>
    issues.push({
      kind: 'type',
      path,
      detail: `cannot unmarshal ${t} into Go struct field ${goStruct}.${jsonPath} of type ${expected}`,
    });
  switch (schema.type) {
    case 'any':
      return;
    case 'string':
      if (t !== 'string') mismatch('string');
      return;
    case 'integer':
      if (t !== 'number' || !Number.isInteger(value)) mismatch(goTypeName(schema));
      return;
    case 'boolean':
      if (t !== 'bool') mismatch('bool');
      return;
    case 'int-or-string':
      if (t !== 'number' && t !== 'string') mismatch('intstr.IntOrString');
      return;
    case 'map':
      if (t !== 'object') {
        mismatch(goTypeName(schema));
        return;
      }
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (typeof v !== 'string') {
          issues.push({
            kind: 'type',
            path: `${path}.${k}`,
            detail: `cannot unmarshal ${jsType(v)} into Go struct field ${goStruct}.${jsonPath} of type string`,
          });
        }
      }
      return;
    case 'array':
      if (t !== 'array') {
        mismatch(`[]${schema.items?.type === 'object' ? 'object' : (schema.items?.type ?? 'string')}`);
        return;
      }
      (value as unknown[]).forEach((item, i) =>
        walk(item, schema.items!, `${path}[${i}]`, jsonPath, issues, goStruct),
      );
      return;
    case 'object': {
      if (t !== 'object') {
        mismatch('object');
        return;
      }
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        const child = schema.fields?.[k];
        const childPath = path ? `${path}.${k}` : k;
        if (!child) {
          issues.push({ kind: 'unknown', path: childPath });
          continue;
        }
        walk(v, child, childPath, jsonPath ? `${jsonPath}.${k}` : k, issues, schema.goStruct ?? goStruct);
      }
    }
  }
}

/** Find the schema node for a dotted explain path like "deployment.spec.replicas". */
export function lookupField(
  kind: string,
  parts: string[],
): { schema: FieldSchema; name: string } | undefined {
  const s = schemaFor(kind);
  if (!s) return undefined;
  let node: FieldSchema = s.root;
  let name = kind;
  for (const p of parts) {
    const holder = node.type === 'array' ? node.items : node;
    const next = holder?.fields?.[p];
    if (!next) return undefined;
    node = next;
    name = p;
  }
  return { schema: node, name };
}
