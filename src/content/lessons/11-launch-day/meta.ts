import type { LessonMeta } from '../../../lessons/types';

export const meta: LessonMeta = {
  id: '11-launch-day',
  order: 11,
  title: 'Launch day',
  summary:
    'Three problems at once on launch day: a failed node, a release that can’t pull its image and a Service that points at nothing. Find each one and fix it at the source.',
  minutes: 20,
  prerequisites: ['10-services'],
  objectives: [
    'Check a cluster from the nodes up to the apps before changing anything.',
    'Follow a request through a Service to its Pods to find where it stops.',
    'Fix each cause where it comes from, and keep the manifest files in step with the cluster.',
  ],
  terms: [
    {
      term: 'Triage',
      definition:
        'A quick look at everything before fixing anything: nodes, then Deployments, then Pods, then the details of whatever looks wrong.',
    },
  ],
  commands: [
    { command: 'kubectl get nodes', description: 'Check that every node is Ready.' },
    {
      command: 'kubectl get pods -l <selector>',
      description: "List exactly the Pods a selector finds, such as a Service's.",
    },
  ],
  sources: [
    {
      title: 'Debug Pods',
      url: 'https://kubernetes.io/docs/tasks/debug/debug-application/debug-pods/',
    },
    {
      title: 'Debug Services',
      url: 'https://kubernetes.io/docs/tasks/debug/debug-application/debug-service/',
    },
    {
      title: 'Troubleshooting Clusters',
      url: 'https://kubernetes.io/docs/tasks/debug/debug-cluster/',
    },
    {
      title: 'Debug Running Pods',
      url: 'https://kubernetes.io/docs/tasks/debug/debug-application/debug-running-pod/',
    },
    { title: 'Nodes: node status', url: 'https://kubernetes.io/docs/reference/node/node-status/' },
    {
      title: 'Force delete StatefulSet Pods (how a Pod on an unresponsive node is removed)',
      url: 'https://kubernetes.io/docs/tasks/run-application/force-delete-stateful-set-pod/',
    },
    { title: 'Images', url: 'https://kubernetes.io/docs/concepts/containers/images/' },
    {
      title: 'Pod lifecycle: Pod conditions',
      url: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-conditions',
    },
    {
      title: 'Taints and tolerations: taint-based evictions',
      url: 'https://kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration/#taint-based-evictions',
    },
    {
      title: 'Deployments: Rolling back a Deployment',
      url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#rolling-back-a-deployment',
    },
    { title: 'Service', url: 'https://kubernetes.io/docs/concepts/services-networking/service/' },
    {
      title: 'Declarative management with kubectl apply',
      url: 'https://kubernetes.io/docs/tasks/manage-kubernetes-objects/declarative-config/',
    },
  ],
};
