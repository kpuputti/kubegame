import { advanceBy, runLines } from '../../../lessons/scenario';
import type { QuizDef } from '../../../lessons/types';
import { isTerminating } from '../../../sim/kinds/pod';
import { createState } from '../../../sim/state';
import { getObject, listObjects } from '../../../sim/store';
import { SPROUT_WEB, sproutwiseImages } from '../../images';
import { sproutApiDeployment } from '../../manifests';

const twoApiPods = () =>
  advanceBy(
    runLines(
      createState({ seed: 72, images: sproutwiseImages() }),
      ['@write sprout-api.yaml', 'kubectl apply -f sprout-api.yaml'],
      {
        files: { 'sprout-api.yaml': sproutApiDeployment(2, '1.1') },
      },
    ).state,
    30,
  );

const webWithTypo = () =>
  advanceBy(
    runLines(createState({ seed: 73, images: sproutwiseImages() }), [
      `kubectl run web-2 --image=${SPROUT_WEB}:1.0 --labels=app=sprout-wbe`,
    ]).state,
    30,
  );

export const quiz: QuizDef = {
  questions: [
    {
      id: 'not-equal',
      kind: 'choice',
      prompt:
        'Three Pods: web-1 has `tier=frontend`, api-1 has `tier=backend`, and scratch has no `tier` label. Which Pods does `kubectl get pods -l tier!=frontend` list?',
      stepRef: 'select',
      options: [
        {
          id: 'both',
          text: 'api-1 and scratch',
          correct: true,
          explanation:
            '`!=` matches Pods whose value is different, and also Pods without that key at all. To skip Pods without a tier, add the bare key too: `-l tier,tier!=frontend`.',
        },
        {
          id: 'api',
          text: 'Only api-1',
          explanation:
            "scratch has no tier label, so its tier isn't frontend either: `!=` matches it too. Add `tier` (has the key) to leave it out.",
        },
        {
          id: 'none',
          text: 'None: != needs every Pod to have the key',
          explanation:
            "scratch's missing tier isn't frontend, so `!=` matches it, and api-1's tier is backend. (An `=` selector, or a bare `tier`, would skip scratch.)",
        },
      ],
    },
    {
      id: 'in-or-comma',
      kind: 'choice',
      prompt:
        'Three Pods: web-1 has `app=sprout-web`, api-1 has `app=sprout-api`, and docs-1 has `app=sprout-docs`. Which command lists web-1 and api-1, and nothing else?',
      stepRef: 'select',
      options: [
        {
          id: 'in',
          text: "kubectl get pods -l 'app in (sprout-web,sprout-api)'",
          correct: true,
          explanation:
            'Right. `in` matches any of the listed values of one key, and the quotes keep the shell away from the brackets and spaces.',
        },
        {
          id: 'comma',
          text: 'kubectl get pods -l app=sprout-web,app=sprout-api',
          explanation:
            "A comma means AND: a Pod would need `app` to be both values at once, which can't happen. This lists nothing.",
        },
        {
          id: 'bare',
          text: 'kubectl get pods -l app',
          explanation:
            'A bare key matches every Pod that has an `app` label, whatever its value, so docs-1 is listed too.',
        },
      ],
    },
    {
      id: 'release',
      kind: 'predict',
      prompt:
        'The `sprout-api` Deployment has `replicas: 2` and a selector `app=sprout-api` (in its `selector.matchLabels`), and both Pods are running. You run `kubectl label pod sprout-api-869c5749bf-gvhlb app=debug --overwrite`. How many Pods are running 30 seconds later?',
      stepRef: 'deployment',
      setup: twoApiPods,
      run: ['kubectl label pod sprout-api-869c5749bf-gvhlb app=debug --overwrite'],
      seconds: 30,
      options: [
        {
          id: 'three',
          text: 'Three: the relabelled Pod, the other one, and a new one',
          correct: true,
          explanation:
            'Right. The relabelled Pod no longer matches the selector, so its ReplicaSet lets go of it and creates a replacement to get back to two. The released Pod keeps running; nothing deletes it.',
        },
        {
          id: 'two',
          text: 'Two: the relabelled Pod is replaced',
          explanation:
            "The ReplicaSet does create a replacement, but it doesn't delete the relabelled Pod: that Pod isn't its Pod any more, so it leaves it alone.",
        },
        {
          id: 'same',
          text: 'Two: the same two as before',
          explanation:
            'The ReplicaSet counts only Pods that match its selector. After the change it sees just one, so it makes another.',
        },
      ],
      outcome: (state) => {
        const live = listObjects(state, 'Pod').filter((p) => !isTerminating(p));
        if (live.length === 3) return 'three';
        return getObject(state, 'Pod', 'sprout-api-869c5749bf-gvhlb') ? 'same' : 'two';
      },
    },
    {
      id: 'fix-overwrite',
      kind: 'fix',
      mode: 'command',
      prompt:
        "web-2's label has a typo: `app=sprout-wbe`. This command should fix it, but kubectl answers `error: 'app' already has a value (sprout-wbe), and --overwrite is false`. Fix the command.",
      stepRef: 'change',
      setup: webWithTypo,
      initial: 'kubectl label pod web-2 app=sprout-web',
      seconds: 5,
      check: (state) => getObject(state, 'Pod', 'web-2')?.metadata.labels?.app === 'sprout-web',
      reference: 'kubectl label pod web-2 app=sprout-web --overwrite',
      explanation:
        "Without `--overwrite`, kubectl label won't replace a value a label already has, so you can't change one by accident.",
    },
    {
      id: 'remove-label',
      kind: 'choice',
      prompt: 'web-1 has the labels `app=sprout-web` and `run=web-1`. Which command removes the `run` label?',
      stepRef: 'change',
      options: [
        {
          id: 'minus',
          text: 'kubectl label pod web-1 run-',
          correct: true,
          explanation: 'Right. A key followed by `-` removes that label. It needs no `--overwrite`.',
        },
        {
          id: 'empty',
          text: 'kubectl label pod web-1 run= --overwrite',
          explanation:
            'That keeps the `run` key and sets its value to empty, which is a valid label. A selector such as `-l run` would still match web-1.',
        },
        {
          id: 'delete',
          text: 'kubectl delete label web-1 run',
          explanation:
            "kubectl delete removes whole objects, and a label isn't an object: it's part of the Pod's metadata. Use kubectl label with `run-`.",
        },
      ],
    },
  ],
};
