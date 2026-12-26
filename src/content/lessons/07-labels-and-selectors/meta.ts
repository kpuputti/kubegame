import type { LessonMeta } from '../../../lessons/types';

export const meta: LessonMeta = {
  id: '07-labels-and-selectors',
  order: 7,
  title: 'Labels and selectors',
  summary:
    'Tag Pods with labels, find them with selectors, and see how Kubernetes objects find their Pods the same way.',
  minutes: 20,
  prerequisites: ['06-pods'],
  objectives: [
    'Add, change and remove labels on Pods, in a manifest and with kubectl label.',
    'List Pods with equality-based and set-based label selectors.',
    'Tell a name (unique, for one object) from a label (shared, for grouping).',
    'Explain how a Deployment finds its Pods by label, and what happens when a label changes.',
  ],
  terms: [
    {
      term: 'Label',
      definition:
        'A key/value pair attached to an object, such as app=sprout-web. Many objects can share a label, and one object can have many.',
    },
    {
      term: 'Label selector',
      definition:
        'A query over labels, such as app=sprout-web or tier in (frontend,backend). kubectl uses it to list objects; Deployments and Services use it to find their Pods.',
    },
    {
      term: 'Equality-based selector',
      definition:
        'A selector with =, == or !=. Commas mean AND: app=sprout-web,tier=frontend needs both. key!=value also matches objects without that key.',
    },
    {
      term: 'Set-based selector',
      definition:
        'A selector with in, notin or a bare key: tier in (frontend,backend), tier notin (db), tier (has the key), !tier (does not).',
    },
  ],
  commands: [
    {
      command: 'kubectl get pods --show-labels',
      description: "List Pods with a column of each one's labels.",
    },
    {
      command: 'kubectl get pods -l <selector>',
      description: 'List only the Pods whose labels match the selector.',
    },
    { command: 'kubectl label pod <name> <key>=<value>', description: 'Add a label to a Pod.' },
    {
      command: 'kubectl label pod <name> <key>=<value> --overwrite',
      description: 'Change a label the Pod already has.',
    },
    { command: 'kubectl label pod <name> <key>-', description: 'Remove a label from a Pod.' },
  ],
  sources: [
    {
      title: 'Labels and selectors',
      url: 'https://kubernetes.io/docs/concepts/overview/working-with-objects/labels/',
    },
    {
      title: 'Object names and IDs',
      url: 'https://kubernetes.io/docs/concepts/overview/working-with-objects/names/',
    },
    {
      title: 'Recommended labels',
      url: 'https://kubernetes.io/docs/concepts/overview/working-with-objects/common-labels/',
    },
    { title: 'kubectl label', url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_label/' },
    { title: 'kubectl get', url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_get/' },
    { title: 'kubectl run', url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_run/' },
    {
      title: 'ReplicaSet: isolating Pods from a ReplicaSet',
      url: 'https://kubernetes.io/docs/concepts/workloads/controllers/replicaset/',
    },
    {
      title: 'Deployments: selector and pod-template-hash label',
      url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/',
    },
    {
      title: 'Owners and dependents',
      url: 'https://kubernetes.io/docs/concepts/overview/working-with-objects/owners-dependents/',
    },
  ],
};
