import type { LessonMeta } from '../../../lessons/types';

export const meta: LessonMeta = {
  id: '09-scaling-and-rolling-updates',
  order: 9,
  title: 'Scaling and rolling updates',
  summary:
    'Scale a Deployment, ship a new version with a rolling update, tune how fast it goes, and roll back a release that went wrong.',
  minutes: 12,
  prerequisites: ['08-replicasets-and-deployments'],
  objectives: [
    'Scale a Deployment with kubectl scale or by changing replicas, and explain why the manifest should say the same.',
    'Explain how a rolling update replaces Pods through a new ReplicaSet, and follow it with kubectl rollout status.',
    'Work out from maxSurge and maxUnavailable how many Pods a rollout may add or take away at a time.',
    'Find a stuck rollout, read the revision history and roll back with kubectl rollout undo.',
  ],
  terms: [
    {
      term: 'Scaling',
      definition:
        "Changing how many copies of a Pod a Deployment runs: its replicas. It doesn't change the Pod template, so no new ReplicaSet is made.",
    },
    {
      term: 'Rolling update',
      definition:
        "A Deployment's default way to change its Pod template: a new ReplicaSet starts new Pods while the old one removes old Pods, a few at a time, so some Pods keep serving throughout.",
    },
    {
      term: 'maxSurge',
      definition: 'How many Pods above replicas a rolling update may create (default 25%, rounded up).',
    },
    {
      term: 'maxUnavailable',
      definition:
        'How many Pods below replicas may be unavailable during a rolling update (default 25%, rounded down).',
    },
    {
      term: 'Revision',
      definition:
        "A numbered version of a Deployment's Pod template, one per ReplicaSet. kubectl rollout history lists them; kubectl rollout undo goes back to one.",
    },
  ],
  commands: [
    {
      command: 'kubectl scale deployment <name> --replicas=<n>',
      description: "Change a Deployment's replicas.",
    },
    {
      command: 'kubectl set image deployment/<name> <container>=<image>',
      description: "Change a container's image in the Pod template; this starts a rolling update.",
    },
    {
      command: 'kubectl rollout status deployment/<name>',
      description: 'Wait for a rollout to finish, printing its progress (add --timeout to stop waiting).',
    },
    {
      command: 'kubectl rollout history deployment/<name>',
      description: "List a Deployment's revisions.",
    },
    {
      command: 'kubectl rollout undo deployment/<name>',
      description: 'Go back to the previous revision (or one chosen with --to-revision).',
    },
  ],
  sources: [
    { title: 'Deployments', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/' },
    {
      title: 'Deployments: Updating a Deployment',
      url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#updating-a-deployment',
    },
    {
      title: 'Deployments: Rolling back a Deployment',
      url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#rolling-back-a-deployment',
    },
    {
      title: 'Deployments: Scaling a Deployment',
      url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#scaling-a-deployment',
    },
    {
      title: 'Deployments: Writing a Deployment Spec (strategy)',
      url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#strategy',
    },
    {
      title: 'ReplicaSet: Scaling a ReplicaSet',
      url: 'https://kubernetes.io/docs/concepts/workloads/controllers/replicaset/#scaling-a-replicaset',
    },
    {
      title: 'Declarative management with kubectl apply',
      url: 'https://kubernetes.io/docs/tasks/manage-kubernetes-objects/declarative-config/',
    },
    { title: 'kubectl scale', url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_scale/' },
    {
      title: 'kubectl set image',
      url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_set/kubectl_set_image/',
    },
    {
      title: 'kubectl rollout',
      url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_rollout/',
    },
    {
      title: 'kubectl rollout status',
      url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_rollout/kubectl_rollout_status/',
    },
    {
      title: 'kubectl rollout history',
      url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_rollout/kubectl_rollout_history/',
    },
    {
      title: 'kubectl rollout undo',
      url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_rollout/kubectl_rollout_undo/',
    },
    {
      title: 'Deployments: Failed Deployment',
      url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#failed-deployment',
    },
    { title: 'Images: image pull back-off', url: 'https://kubernetes.io/docs/concepts/containers/images/' },
  ],
};
