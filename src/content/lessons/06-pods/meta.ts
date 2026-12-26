import type { LessonMeta } from '../../../lessons/types';

export const meta: LessonMeta = {
  id: '06-pods',
  order: 6,
  title: 'Pods',
  summary: 'Run your first Pod, look inside it, fix one that will not start, and write your first manifest.',
  minutes: 11,
  // Lesson 5 (cluster architecture) comes first once it exists; see docs/DECISIONS.md.
  prerequisites: [],
  objectives: [
    'Explain what a Pod is and how it relates to containers.',
    'Create, list, inspect and delete Pods with kubectl.',
    "Tell a Pod's phase from its containers' states, and read the STATUS column.",
    "Find out from a Pod's events why it won't start.",
    'Write a Pod manifest and apply it.',
  ],
  terms: [
    {
      term: 'Pod',
      definition:
        'The smallest thing you can create and manage in Kubernetes: one or more containers that run together on one node and share an IP address.',
    },
    {
      term: 'Pod phase',
      definition:
        'A one-word summary of where a Pod is in its life: Pending, Running, Succeeded, Failed or Unknown. Shown as Status in kubectl describe (except while the Pod is being deleted).',
    },
    {
      term: 'Container state',
      definition:
        'What one container in a Pod is doing: Waiting (with a reason such as ImagePullBackOff), Running, or Terminated (with a reason and an exit code).',
    },
    {
      term: 'Event',
      definition:
        'A short record of something that happened to an object, with a reason such as Scheduled (the Pod was placed on a node) or Failed (an image could not be pulled). kubectl describe lists them at the bottom.',
    },
    {
      term: 'ImagePullBackOff',
      definition:
        'A container is waiting because its image could not be pulled. The kubelet keeps retrying, waiting longer each time (up to 5 minutes).',
    },
    {
      term: 'CrashLoopBackOff',
      definition:
        'A container keeps exiting and the kubelet waits longer before each restart (up to 5 minutes by default).',
    },
    {
      term: 'Manifest',
      definition:
        'A YAML (or JSON) file that describes the objects you want. kubectl apply -f sends it to the cluster.',
    },
  ],
  commands: [
    {
      command: 'kubectl run <name> --image=<image>',
      description: 'Create a single Pod that runs one image.',
    },
    {
      command: 'kubectl get pods',
      description: 'List the Pods with their READY count, STATUS, restarts and age.',
    },
    { command: 'kubectl get pods -o wide', description: "Also show each Pod's IP address and node." },
    {
      command: 'kubectl describe pod <name>',
      description: "Show a Pod's details, its containers' states and its recent events.",
    },
    { command: 'kubectl logs <pod>', description: "Print what the Pod's container wrote to its output." },
    {
      command: 'kubectl logs <pod> --previous',
      description: 'Print the output of the container before its last restart.',
    },
    { command: 'kubectl delete pod <name>', description: 'Delete a Pod. Its containers are stopped first.' },
    {
      command: 'kubectl apply -f <file>',
      description: 'Create or update the objects described in a manifest file.',
    },
  ],
  sources: [
    { title: 'Pods', url: 'https://kubernetes.io/docs/concepts/workloads/pods/' },
    { title: 'Pod lifecycle', url: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/' },
    {
      title: 'Container restarts',
      url: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#container-restarts',
    },
    {
      title: 'Namespaces',
      url: 'https://kubernetes.io/docs/concepts/overview/working-with-objects/namespaces/',
    },
    { title: 'Images', url: 'https://kubernetes.io/docs/concepts/containers/images/' },
    {
      title: 'Pod termination',
      url: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination',
    },
    {
      title: 'Pod API reference',
      url: 'https://kubernetes.io/docs/reference/kubernetes-api/workload-resources/pod-v1/',
    },
    {
      title: 'Objects in Kubernetes',
      url: 'https://kubernetes.io/docs/concepts/overview/working-with-objects/',
    },
    { title: 'Debug Pods', url: 'https://kubernetes.io/docs/tasks/debug/debug-application/debug-pods/' },
    { title: 'kubectl run', url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_run/' },
    { title: 'kubectl get', url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_get/' },
    {
      title: 'kubectl describe',
      url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_describe/',
    },
    { title: 'kubectl logs', url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_logs/' },
    {
      title: 'kubectl delete',
      url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_delete/',
    },
    {
      title: 'kubectl apply',
      url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_apply/',
    },
  ],
};
