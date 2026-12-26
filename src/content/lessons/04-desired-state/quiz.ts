import { readyPodsWith } from '../../../lessons/goals';
import { advanceBy, runLines } from '../../../lessons/scenario';
import type { QuizDef } from '../../../lessons/types';
import { normaliseImageRef } from '../../../sim/images';
import { isTerminating } from '../../../sim/kinds/pod';
import { createState } from '../../../sim/state';
import { listObjects } from '../../../sim/store';
import type { SimState } from '../../../sim/types';
import { SPROUT_API, sproutwiseImages } from '../../images';
import { FILE, manifest } from './puzzle';

const cluster = (seed: number, files: Record<string, string> = {}) =>
  createState({ seed, images: sproutwiseImages(), files });

/** Three sprout-api 1.1 Pods, applied and running for 20 seconds. */
const running3 = (seed: number): SimState =>
  advanceBy(runLines(cluster(seed, { [FILE]: manifest(3, '1.1') }), [`kubectl apply -f ${FILE}`]).state, 20);

const sproutPods = (state: SimState) =>
  listObjects(state, 'Pod').filter((p) => p.metadata.labels?.['app'] === 'sprout-api');

export const quiz: QuizDef = {
  questions: [
    {
      id: 'style',
      kind: 'choice',
      prompt: 'Which of these is declarative?',
      stepRef: 'describe',
      options: [
        {
          id: 'manifest',
          text: 'A file that says `replicas: 3` and which image to run, sent with `kubectl apply -f`',
          correct: true,
          explanation:
            'Right. It describes the result you want and leaves the steps (which machine, how many to start or stop) to the cluster.',
        },
        {
          id: 'runs',
          text: 'Three `docker run -d` commands, one for each copy',
          explanation:
            'Each command is a step that runs once. A restart policy can restart a copy on the same machine, but nothing remembers that three were wanted, or runs them elsewhere.',
        },
        {
          id: 'script',
          text: 'A script that runs `docker stop`, `docker rm` and `docker run` in that order',
          explanation:
            'A script is still a list of steps. It does them once, in order, and doesn’t check later that the result still holds.',
        },
      ],
    },
    {
      id: 'no-gap',
      kind: 'choice',
      prompt:
        'A Deployment asks for 3 replicas, and 3 of its Pods are running and ready. What does its controller do?',
      stepRef: 'loop',
      options: [
        {
          id: 'watch',
          text: 'Nothing, but it keeps watching in case that changes',
          correct: true,
          explanation:
            'Right. With no difference between desired and current state there is nothing to do. The loop keeps going so it can react to the next change.',
        },
        {
          id: 'extra',
          text: 'It starts an extra Pod now and then, just in case',
          explanation:
            'The controller acts only on a difference. Three wanted and three ready means no difference.',
        },
        {
          id: 'done',
          text: 'It stops for good: its job is done',
          explanation:
            'The loop never finishes. If it stopped, nobody would notice when a Pod or a machine disappears later.',
        },
      ],
    },
    {
      id: 'delete-one',
      kind: 'predict',
      prompt:
        'A Deployment keeps 3 copies of sprout-api running. You delete one of its Pods with `kubectl delete pod`. How many sprout-api Pods are ready 20 seconds after the delete command finishes?',
      stepRef: 'heal',
      setup: () => running3(41),
      run: (state) => [`kubectl delete pod ${sproutPods(state)[0]!.metadata.name}`],
      seconds: 20,
      options: [
        {
          id: 'three',
          text: 'Three: a new Pod replaced the deleted one',
          correct: true,
          explanation:
            'Right. Three are wanted, two are left, so a controller creates one more. The new Pod gets a new name.',
        },
        {
          id: 'two',
          text: 'Two: you deleted one, and nothing brings it back',
          explanation:
            'That’s what happens with a Pod that has no Deployment looking after it (lesson 6). A Deployment’s Pods are watched by a controller that notices the gap and fills it.',
        },
        {
          id: 'four',
          text: 'Four: the controller adds a spare to be safe',
          explanation: 'The controller aims for exactly the number in `replicas`, no more.',
        },
      ],
      outcome: (state) => {
        const n = readyPodsWith(state, { app: 'sprout-api' }).length;
        return n >= 4 ? 'four' : n === 3 ? 'three' : 'two';
      },
    },
    {
      id: 'node-quiet',
      kind: 'predict',
      prompt:
        'Three sprout-api Pods run, one on each machine. Then `node-2` loses power. One minute later, what does `kubectl get pods` show for the Pod on `node-2`?',
      stepRef: 'heal',
      setup: () => running3(42),
      run: ['@node-down node-2'],
      seconds: 60,
      options: [
        {
          id: 'running',
          text: 'Still `Running`: that’s the last thing `node-2` reported',
          correct: true,
          explanation:
            'Right. By now the cluster has marked (or is about to mark) `node-2` NotReady, but it waits about 5 more minutes before replacing its Pods, in case the machine comes back.',
        },
        {
          id: 'terminating',
          text: '`Terminating`: Kubernetes is already deleting it',
          explanation:
            'Not yet. That happens after the 5-minute wait, about six minutes after the power cut.',
        },
        {
          id: 'gone',
          text: 'It’s gone, and a new Pod already runs on another machine',
          explanation:
            'Kubernetes doesn’t replace Pods the moment a machine goes quiet. It first waits to see whether the machine comes back.',
        },
      ],
      outcome: (state) => {
        const pod = sproutPods(state).find((p) => p.spec.nodeName === 'node-2');
        if (!pod) return 'gone';
        return isTerminating(pod) ? 'terminating' : 'running';
      },
    },
    {
      id: 'fix-four',
      kind: 'fix',
      mode: 'yaml',
      prompt:
        'The team wants four copies of sprout-api 1.1. Fix this manifest so that applying it gives them that.',
      stepRef: 'loop',
      setup: () => cluster(43),
      file: FILE,
      initial: manifest(2, '1.0'),
      seconds: 30,
      check: (state) => {
        const pods = readyPodsWith(state, { app: 'sprout-api' });
        return (
          pods.length === 4 &&
          pods.every(
            (p) => normaliseImageRef(p.spec.containers[0]!.image) === normaliseImageRef(`${SPROUT_API}:1.1`),
          )
        );
      },
      reference: manifest(4, '1.1'),
      explanation:
        'Two lines describe the result: `replicas: 4` and the image tag `1.1`. You change the description; the controller works out which Pods to create or remove.',
    },
  ],
};
