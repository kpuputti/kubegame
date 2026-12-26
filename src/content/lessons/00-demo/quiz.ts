import { readyPodsWith } from '../../../lessons/goals';
import type { QuizDef } from '../../../lessons/types';
import { createState } from '../../../sim/state';
import { getObject } from '../../../sim/store';
import { advanceBy, runLines } from '../../../lessons/scenario';

const withWeb = () =>
  advanceBy(
    runLines(createState({ seed: 7 }), ['kubectl create deployment web --image=nginx:1.27 --replicas=3'])
      .state,
    30,
  );

const BROKEN = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: shop
spec:
  replicas: 2
  selector:
    matchLabels:
      app: shop
  template:
    metadata:
      labels:
        app: shopp
    spec:
      containers:
        - name: shop
          image: nginx:1.27
`;

export const quiz: QuizDef = {
  questions: [
    {
      id: 'what-is-node',
      kind: 'choice',
      prompt: 'In the diagram, what is a node?',
      stepRef: 'cluster',
      options: [
        {
          id: 'machine',
          text: 'A machine in the cluster that runs Pods',
          correct: true,
          explanation: 'Right: nodes are the machines (real or virtual) that Pods run on.',
        },
        {
          id: 'pod',
          text: 'Another name for a Pod',
          explanation: 'Pods run on nodes; they are different things.',
        },
        {
          id: 'file',
          text: 'A manifest file',
          explanation: 'Manifests describe objects; nodes are machines.',
        },
      ],
    },
    {
      id: 'delete-pod',
      kind: 'predict',
      prompt:
        'The web Deployment has 3 ready Pods. You delete one of them. How many ready web Pods are there 30 seconds later?',
      stepRef: 'cluster',
      setup: withWeb,
      run: (state) => [`kubectl delete pod ${readyPodsWith(state, { app: 'web' })[0]!.metadata.name}`],
      seconds: 30,
      options: [
        {
          id: '3',
          text: '3',
          correct: true,
          explanation: 'The Deployment notices one Pod is missing and creates a replacement.',
        },
        {
          id: '2',
          text: '2',
          explanation:
            'Nothing would replace a bare Pod, but these Pods belong to a Deployment, which keeps 3 running.',
        },
        { id: '0', text: '0', explanation: 'Deleting one Pod does not remove the others.' },
      ],
      outcome: (state) => String(readyPodsWith(state, { app: 'web' }).length),
    },
    {
      id: 'fix-labels',
      kind: 'fix',
      mode: 'yaml',
      prompt: 'This manifest is rejected. Fix it so the shop Deployment runs 2 Pods.',
      stepRef: 'manifest',
      setup: () => createState({ seed: 8 }),
      file: 'shop.yaml',
      initial: BROKEN,
      seconds: 30,
      check: (state) => (getObject(state, 'Deployment', 'shop')?.status?.readyReplicas ?? 0) === 2,
      reference: BROKEN.replace('app: shopp', 'app: shop'),
      explanation:
        "The Pod template's labels must match the selector, or the API server rejects the Deployment.",
    },
    {
      id: 'fix-scale',
      kind: 'fix',
      mode: 'command',
      prompt: 'This command has a typo. Fix it so the web Deployment has 5 replicas.',
      setup: withWeb,
      initial: 'kubectl scale deployment web --replica=5',
      seconds: 1,
      check: (state) => getObject(state, 'Deployment', 'web')?.spec.replicas === 5,
      reference: 'kubectl scale deployment web --replicas=5',
      explanation: 'The flag is --replicas (plural).',
    },
  ],
};
