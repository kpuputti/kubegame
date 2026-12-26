import type { LessonMeta } from '../../../lessons/types';

// Throwaway lesson that exercises every framework component (PLAN M5). Deleted after M6.
export const meta: LessonMeta = {
  id: '00-demo',
  order: 0,
  title: 'Framework demo',
  summary: 'A throwaway lesson that exercises every part of the lesson framework.',
  minutes: 5,
  prerequisites: [],
  objectives: ['Click through every kind of lesson component.'],
  terms: [
    {
      term: 'Deployment',
      definition:
        'An object that keeps a set number of identical Pods running and replaces them when they fail.',
    },
  ],
  commands: [
    { command: 'kubectl get pods', description: 'List the Pods in the current namespace.' },
    {
      command: 'kubectl apply -f <file>',
      description: 'Create or update the objects described in a manifest file.',
    },
  ],
  sources: [
    { title: 'Deployments', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/' },
  ],
};
