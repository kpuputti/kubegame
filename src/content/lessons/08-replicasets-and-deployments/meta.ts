import type { LessonMeta } from '../../../lessons/types';

export const meta: LessonMeta = {
  id: '08-replicasets-and-deployments',
  order: 8,
  title: 'ReplicaSets and Deployments',
  summary:
    'Find out who replaces a Pod, how a Deployment owns a ReplicaSet that owns Pods, and replace hand-made Pods with a Deployment.',
  minutes: 12,
  prerequisites: ['07-labels-and-selectors'],
  objectives: [
    "Explain why a hand-made Pod is never replaced, and which object replaces a Deployment's Pods.",
    'Follow the chain Deployment → ReplicaSet → Pod with kubectl get and describe, and read ownerReferences.',
    'Predict what deleting an owner does to the objects it owns.',
    'Write a Deployment manifest whose selector matches its Pod template, and replace hand-made Pods with it.',
  ],
  terms: [
    {
      term: 'ReplicaSet',
      definition:
        'An object that keeps a set number of Pods running: it counts the Pods it owns that match its selector and creates Pods from its template, or deletes extras, until the count matches replicas.',
    },
    {
      term: 'Pod template',
      definition:
        "The template part of a Deployment or ReplicaSet: a Pod's metadata and spec, without a name. Every new Pod is made from it.",
    },
    {
      term: 'Owner reference',
      definition:
        "An entry in an object's metadata.ownerReferences naming the object that owns it, such as a Pod's ReplicaSet. kubectl describe shows the controlling owner as Controlled By.",
    },
    {
      term: 'Garbage collection',
      definition:
        'By default, Kubernetes deletes objects whose owners are all gone: delete a Deployment, and the garbage collector deletes its ReplicaSets, then their Pods.',
    },
  ],
  commands: [
    {
      command: 'kubectl get replicasets',
      description: 'List ReplicaSets (short name: rs) with desired, current and ready counts.',
    },
    {
      command: 'kubectl describe rs <name>',
      description: "A ReplicaSet's selector, replicas, Pod template, owner and events.",
    },
    {
      command: 'kubectl get pod <name> -o yaml',
      description: "The Pod's full object, including metadata.ownerReferences.",
    },
    {
      command: 'kubectl delete deployment <name>',
      description: 'Delete a Deployment; by default its ReplicaSets and Pods are deleted with it.',
    },
  ],
  sources: [
    { title: 'ReplicaSet', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/replicaset/' },
    { title: 'Deployments', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/' },
    {
      title: 'Owners and dependents',
      url: 'https://kubernetes.io/docs/concepts/overview/working-with-objects/owners-dependents/',
    },
    {
      title: 'Garbage collection',
      url: 'https://kubernetes.io/docs/concepts/architecture/garbage-collection/',
    },
    {
      title: 'Pods: Pod templates',
      url: 'https://kubernetes.io/docs/concepts/workloads/pods/#pod-templates',
    },
    { title: 'kubectl get', url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_get/' },
    {
      title: 'kubectl describe',
      url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_describe/',
    },
    {
      title: 'kube-controller-manager',
      url: 'https://kubernetes.io/docs/reference/command-line-tools-reference/kube-controller-manager/',
    },
    {
      title: 'kubectl delete',
      url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_delete/',
    },
  ],
};
