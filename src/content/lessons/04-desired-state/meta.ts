import type { LessonMeta } from '../../../lessons/types';

export const meta: LessonMeta = {
  id: '04-desired-state',
  order: 4,
  title: 'Desired state',
  summary:
    'Describe what you want instead of listing steps, and watch a loop keep the cluster matching your description.',
  minutes: 20,
  prerequisites: ['03-running-containers'],
  objectives: [
    'Tell imperative commands from a declarative description.',
    'Explain desired state, current state and the loop that compares them.',
    'Change what runs by editing a manifest and applying it again.',
    'Predict how the cluster reacts when a Pod is deleted or a node fails.',
  ],
  terms: [
    {
      term: 'Imperative',
      definition:
        'Saying what to do, step by step: "start this container", "stop that one". Each command does one thing, once.',
    },
    {
      term: 'Declarative',
      definition:
        'Describing the result you want, such as "three copies of sprout-api 1.1", and leaving the steps to the system.',
    },
    {
      term: 'Desired state',
      definition: "What you've asked the cluster for, stored in an object's spec (for example, replicas: 3).",
    },
    {
      term: 'Current state',
      definition: "What is really happening in the cluster right now, reported in an object's status.",
    },
    {
      term: 'Controller',
      definition:
        'A loop in Kubernetes that watches some objects, compares their desired state with the current state, and acts to close the gap.',
    },
    {
      term: 'Reconciliation',
      definition: 'Making the current state match the desired state, again and again: observe, compare, act.',
    },
    {
      term: 'Deployment',
      definition:
        'A Kubernetes object that keeps a chosen number of identical Pods running from one Pod template (lesson 8 covers it in depth).',
    },
  ],
  commands: [
    {
      command: 'kubectl apply -f <file>',
      description:
        'Send the description in a manifest file to the cluster: create the objects, or update them to match.',
    },
    {
      command: 'kubectl get deployment <name>',
      description: 'Show how many of the Pods you asked for are ready.',
    },
    { command: 'kubectl get nodes', description: "List the cluster's nodes and whether each one is Ready." },
    {
      command: 'kubectl get pods',
      description: 'List the Pods. Add -o wide to see which node each one runs on.',
    },
    {
      command: 'kubectl delete pod <name>',
      description: 'Delete a Pod. If a Deployment manages it, a replacement is created.',
    },
  ],
  sources: [
    {
      title: 'Kubernetes object management',
      url: 'https://kubernetes.io/docs/concepts/overview/working-with-objects/object-management/',
    },
    {
      title: 'Objects in Kubernetes (spec and status)',
      url: 'https://kubernetes.io/docs/concepts/overview/working-with-objects/',
    },
    { title: 'Controllers', url: 'https://kubernetes.io/docs/concepts/architecture/controller/' },
    { title: 'Deployments', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/' },
    {
      title: 'Declarative management with configuration files',
      url: 'https://kubernetes.io/docs/tasks/manage-kubernetes-objects/declarative-config/',
    },
    {
      title: 'Nodes: node status and heartbeats',
      url: 'https://kubernetes.io/docs/concepts/architecture/nodes/',
    },
    { title: 'Node status', url: 'https://kubernetes.io/docs/reference/node/node-status/' },
    {
      title: 'Pods stuck Terminating on an unreachable node',
      url: 'https://kubernetes.io/docs/tasks/run-application/force-delete-stateful-set-pod/',
    },
    { title: 'Pods', url: 'https://kubernetes.io/docs/concepts/workloads/pods/' },
    {
      title: 'Taints and tolerations: taint based evictions',
      url: 'https://kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration/#taint-based-evictions',
    },
    {
      title: 'kube-controller-manager (node-monitor-grace-period)',
      url: 'https://kubernetes.io/docs/reference/command-line-tools-reference/kube-controller-manager/',
    },
    {
      title: 'Admission controllers: DefaultTolerationSeconds',
      url: 'https://kubernetes.io/docs/reference/access-authn-authz/admission-controllers/#defaulttolerationseconds',
    },
    { title: 'kubectl apply', url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_apply/' },
    { title: 'Pod termination', url: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-termination/' },
    { title: 'ReplicaSet', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/replicaset/' },
    { title: 'docker container stop', url: 'https://docs.docker.com/reference/cli/docker/container/stop/' },
    {
      title: 'kubectl delete',
      url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_delete/',
    },
  ],
};
