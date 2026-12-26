import { readyPodsWith, useAManifest } from '../../../lessons/goals';
import type { PuzzleDef } from '../../../lessons/types';
import { createState } from '../../../sim/state';
import { getObject } from '../../../sim/store';

const MANIFEST = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 1
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: web
          image: nginx:1.27
`;

export const puzzle: PuzzleDef = {
  title: 'Three copies of the demo page',
  brief: 'Run the `web` Deployment with 3 ready Pods. Use the manifest in the editor.',
  setup: () => createState({ seed: 100 }),
  enabled: { kubectl: true, docker: false },
  editor: { path: 'web.yaml', content: MANIFEST },
  goals: [
    {
      id: 'deployment',
      label: 'A Deployment named web exists',
      check: ({ state }) => getObject(state, 'Deployment', 'web') !== undefined,
    },
    {
      id: 'ready',
      label: '3 Pods labelled app=web are ready',
      check: ({ state }) => readyPodsWith(state, { app: 'web' }).length === 3,
    },
  ],
  rules: [useAManifest],
  hints: [
    'The editor holds a manifest. Which number decides how many Pods there are?',
    'Change `replicas` in the manifest, then press Apply (or run `kubectl apply -f web.yaml`).',
    'Set `replicas: 3` in the editor and press Apply. Then run `kubectl get pods` until all three are Running.',
  ],
  suggestions: ['kubectl get pods', 'kubectl apply -f web.yaml'],
  solution: ['@write web.yaml', 'kubectl apply -f web.yaml'],
  solutionFiles: { 'web.yaml': MANIFEST.replace('replicas: 1', 'replicas: 3') },
};
