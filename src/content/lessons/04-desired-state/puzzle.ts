import { readyPodsWith, useAManifest } from '../../../lessons/goals';
import { advanceBy, runLines } from '../../../lessons/scenario';
import type { PuzzleDef } from '../../../lessons/types';
import { normaliseImageRef } from '../../../sim/images';
import { createState } from '../../../sim/state';
import { getObject } from '../../../sim/store';
import type { SimState } from '../../../sim/types';
import { SPROUT_API, sproutwiseImages } from '../../images';

export const FILE = 'sprout-api.yaml';
const WANT_IMAGE = `${SPROUT_API}:1.1`;

export const manifest = (replicas: number, version: string) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: sprout-api
spec:
  replicas: ${replicas}
  selector:
    matchLabels:
      app: sprout-api
  template:
    metadata:
      labels:
        app: sprout-api
    spec:
      containers:
        - name: sprout-api
          image: ${SPROUT_API}:${version}
`;

const START = manifest(1, '1.1');

/** The Deployment asks for three copies of sprout-api 1.1. */
function asksForThree(state: SimState): boolean {
  const d = getObject(state, 'Deployment', 'sprout-api');
  const image = d?.spec.template.spec.containers[0]?.image;
  return (
    d?.spec.replicas === 3 &&
    image !== undefined &&
    normaliseImageRef(image) === normaliseImageRef(WANT_IMAGE)
  );
}

/** Three ready sprout-api Pods, all running 1.1. */
function threeReady(state: SimState): boolean {
  const pods = readyPodsWith(state, { app: 'sprout-api' });
  return (
    pods.length === 3 &&
    pods.every((p) => normaliseImageRef(p.spec.containers[0]!.image) === normaliseImageRef(WANT_IMAGE))
  );
}

export const puzzle: PuzzleDef = {
  title: 'Three copies, kept true',
  brief:
    `Kit's practice cluster runs one copy of sprout-api 1.1, from the manifest open in the editor as \`${FILE}\`. ` +
    'One copy is a single point of failure. Change the description in the editor so it asks for three copies, and apply it. ' +
    'Then test the loop: delete one of the Pods by hand and check that three are ready again.',
  setup: () => {
    const start = createState({ seed: 4, images: sproutwiseImages(), files: { [FILE]: START } });
    return advanceBy(runLines(start, [`kubectl apply -f ${FILE}`]).state, 30);
  },
  enabled: { kubectl: true, docker: false },
  editor: { path: FILE, content: START },
  goals: [
    {
      id: 'desired',
      label: 'The sprout-api Deployment asks for 3 replicas',
      check: ({ state }) => asksForThree(state),
    },
    {
      id: 'ready',
      label: 'Three sprout-api 1.1 Pods are running and ready',
      check: ({ state }) => threeReady(state),
    },
    {
      id: 'heal',
      label: 'After applying, you deleted a sprout-api Pod, and three are ready again',
      check: ({ state, history }) => {
        // The deletion must come after your first apply. Any sprout-api Pod you delete is the Deployment's, so it gets replaced.
        const applied = history.findIndex((h) => h.exitCode === 0 && /^kubectl\s+apply\b/.test(h.command));
        const deleted = history.some(
          (h, i) =>
            i > applied &&
            applied >= 0 &&
            h.exitCode === 0 &&
            h.calls.some((c) => c.verb === 'delete' && c.kind === 'Pod'),
        );
        return deleted && asksForThree(state) && threeReady(state);
      },
    },
  ],
  rules: [useAManifest],
  hints: [
    'Describe the result, not the steps. Which line in the manifest says how many copies to run?',
    'Set `replicas: 3` and press Apply. When `kubectl get pods` shows three Pods Running, delete one: type `kubectl delete pod sprout-api-` and press Tab to see the names, then type the end of one. The delete takes about 30 seconds.',
    'Change `replicas: 1` to `replicas: 3` in the editor, press Apply, wait for three Running Pods in `kubectl get pods`, ' +
      'then run `kubectl delete pod` followed by one of the names. A new Pod replaces it.',
  ],
  suggestions: ['kubectl get pods', 'kubectl get deployment sprout-api', `kubectl apply -f ${FILE}`],
  win: [
    { who: 'theo', text: 'You deleted one and a new one just appeared. Nobody typed a thing.' },
    { who: 'rosa', text: 'So the cluster puts things back by itself? Even at 3am?' },
    {
      who: 'kit',
      text: 'As long as it has a working machine to put them on. Next: what the cluster is made of.',
    },
  ],
  solution: [
    `@write ${FILE}`,
    `kubectl apply -f ${FILE}`,
    '@wait 40',
    'kubectl delete pod sprout-api-869c5749bf-8zps2',
    '@wait 20',
  ],
  solutionFiles: { [FILE]: manifest(3, '1.1') },
};
