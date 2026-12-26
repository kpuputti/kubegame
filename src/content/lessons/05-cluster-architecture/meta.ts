import type { LessonMeta } from '../../../lessons/types';

export const meta: LessonMeta = {
  id: '05-cluster-architecture',
  order: 5,
  title: 'Cluster architecture',
  summary:
    'Tour the parts of a cluster, follow one command from kubectl to a running container, and see what each part does when a machine fails.',
  minutes: 11,
  prerequisites: ['04-desired-state'],
  objectives: [
    'Tell the control plane from the worker nodes.',
    'Name the main components and what each one does.',
    'Follow a kubectl command through the API server, etcd, the controllers, the scheduler and the kubelet.',
    'Explain what keeps working, and what stops, when a node or the control plane fails.',
  ],
  terms: [
    {
      term: 'Control plane',
      definition:
        'The parts of Kubernetes that store the desired state and make decisions about the cluster: the API server, etcd, the scheduler and the controller manager (plus a cloud controller manager on clusters run by a cloud provider).',
    },
    {
      term: 'Worker node',
      definition: 'A machine that runs your Pods. Each one runs a kubelet and a container runtime.',
    },
    {
      term: 'API server',
      definition:
        'The front door of the cluster. kubectl and every other component read and change the cluster only through it.',
    },
    {
      term: 'etcd',
      definition:
        'The key-value store where the cluster keeps all its objects. Only the API server talks to it directly.',
    },
    {
      term: 'Scheduler',
      definition: 'Picks a node for each new Pod that has none yet.',
    },
    {
      term: 'Controller manager',
      definition:
        'One program (kube-controller-manager) that runs the built-in controllers, such as the Deployment, ReplicaSet and node controllers.',
    },
    {
      term: 'Kubelet',
      definition:
        "The agent on every node. It starts the containers of the Pods assigned to its node, reports how they're doing, and tells the control plane the node is alive.",
    },
    {
      term: 'Container runtime',
      definition:
        'The software on each node that actually runs containers, such as containerd. The kubelet tells it what to run.',
    },
  ],
  commands: [
    { command: 'kubectl get nodes', description: "List the cluster's nodes and whether each one is Ready." },
    {
      command: 'kubectl describe node <name>',
      description: "Show a node's conditions, taints, Pods and recent events.",
    },
    {
      command: 'kubectl get events',
      description: 'List recent events: what the cluster did and noticed.',
    },
    {
      command: 'kubectl get events --field-selector involvedObject.name=<name>',
      description: 'Only the events about one object.',
    },
  ],
  sources: [
    { title: 'Cluster architecture', url: 'https://kubernetes.io/docs/concepts/architecture/' },
    { title: 'Kubernetes components', url: 'https://kubernetes.io/docs/concepts/overview/components/' },
    {
      title: 'Kubernetes scheduler',
      url: 'https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/',
    },
    { title: 'Controllers', url: 'https://kubernetes.io/docs/concepts/architecture/controller/' },
    {
      title: 'kube-controller-manager',
      url: 'https://kubernetes.io/docs/reference/command-line-tools-reference/kube-controller-manager/',
    },
    { title: 'kubelet', url: 'https://kubernetes.io/docs/reference/command-line-tools-reference/kubelet/' },
    { title: 'Nodes', url: 'https://kubernetes.io/docs/concepts/architecture/nodes/' },
    { title: 'Node status and heartbeats', url: 'https://kubernetes.io/docs/reference/node/node-status/' },
    { title: 'Leases (node heartbeats)', url: 'https://kubernetes.io/docs/concepts/architecture/leases/' },
    {
      title: 'Container runtimes',
      url: 'https://kubernetes.io/docs/setup/production-environment/container-runtimes/',
    },
    {
      title: 'Communication between nodes and the control plane',
      url: 'https://kubernetes.io/docs/concepts/architecture/control-plane-node-communication/',
    },
    {
      title: 'Operating etcd clusters for Kubernetes',
      url: 'https://kubernetes.io/docs/tasks/administer-cluster/configure-upgrade-etcd/',
    },
    {
      title: 'Troubleshooting clusters: cluster failure modes',
      url: 'https://kubernetes.io/docs/tasks/debug/debug-cluster/',
    },
    {
      title: 'Options for highly available topology',
      url: 'https://kubernetes.io/docs/setup/production-environment/tools/kubeadm/ha-topology/',
    },
    { title: 'Install tools: kind', url: 'https://kubernetes.io/docs/tasks/tools/' },
    {
      title: 'Namespaces',
      url: 'https://kubernetes.io/docs/concepts/overview/working-with-objects/namespaces/',
    },
    { title: 'OCI image specification', url: 'https://github.com/opencontainers/image-spec' },
    {
      title: 'Taints and tolerations: taint based evictions',
      url: 'https://kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration/#taint-based-evictions',
    },
    {
      title: 'Event (API reference)',
      url: 'https://kubernetes.io/docs/reference/kubernetes-api/cluster-resources/event-v1/',
    },
    {
      title: 'Field selectors',
      url: 'https://kubernetes.io/docs/concepts/overview/working-with-objects/field-selectors/',
    },
    {
      title: 'kubectl describe',
      url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_describe/',
    },
  ],
};
