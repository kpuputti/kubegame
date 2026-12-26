import { deploymentReady } from '../../../lessons/goals';
import { advanceBy, runLines } from '../../../lessons/scenario';
import type { QuizDef } from '../../../lessons/types';
import { isTerminating } from '../../../sim/kinds/pod';
import { createState } from '../../../sim/state';
import { listObjects } from '../../../sim/store';
import { SPROUT_WEB, sproutwiseImages } from '../../images';
import { sproutApiDeployment } from '../../manifests';

const webDeployment = (replicas: number, templateApp = 'sprout-web') => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: sprout-web
spec:
  replicas: ${replicas}
  selector:
    matchLabels:
      app: sprout-web
  template:
    metadata:
      labels:
        app: ${templateApp}
    spec:
      containers:
        - name: sprout-web
          image: ${SPROUT_WEB}:1.0
`;

const withApi = () =>
  advanceBy(
    runLines(
      createState({ seed: 81, images: sproutwiseImages() }),
      ['@write sprout-api.yaml', 'kubectl apply -f sprout-api.yaml'],
      {
        files: { 'sprout-api.yaml': sproutApiDeployment(3, '1.1') },
      },
    ).state,
    30,
  );

const withBareWeb = () =>
  advanceBy(
    runLines(
      createState({ seed: 82, images: sproutwiseImages(), files: { 'sprout-web.yaml': webDeployment(2) } }),
      [`kubectl run web-1 --image=${SPROUT_WEB}:1.0 --labels=app=sprout-web`],
    ).state,
    30,
  );

const live = (state: Parameters<typeof listObjects>[0]) =>
  listObjects(state, 'Pod').filter((p) => !isTerminating(p));

export const quiz: QuizDef = {
  questions: [
    {
      id: 'who-replaces',
      kind: 'choice',
      prompt: "One of the sprout-api Deployment's Pods is deleted. Which controller creates its replacement?",
      stepRef: 'replicaset',
      options: [
        {
          id: 'rs',
          text: "The ReplicaSet controller, for the Deployment's ReplicaSet",
          correct: true,
          explanation:
            'Right. The ReplicaSet counts the Pods matching its selector, sees one too few, and creates a new Pod from its template.',
        },
        {
          id: 'deployment',
          text: 'The Deployment controller, directly',
          explanation:
            "The Deployment manages ReplicaSets, not Pods. It set the ReplicaSet's replicas to 3; the ReplicaSet does the counting and creates the Pod.",
        },
        {
          id: 'kubelet',
          text: "The kubelet on the Pod's node",
          explanation:
            "The kubelet restarts containers inside the Pods on its node, but it doesn't make replacement Pods for a ReplicaSet. Once the Pod is deleted, the kubelet just stops its containers.",
        },
        {
          id: 'scheduler',
          text: 'The scheduler',
          explanation:
            'The scheduler only picks a node for a Pod that already exists. Something else has to create the Pod first.',
        },
      ],
    },
    {
      id: 'delete-deployment',
      kind: 'predict',
      prompt:
        'The sprout-api Deployment runs 3 Pods through its ReplicaSet. You run `kubectl delete deployment sprout-api`. What does `kubectl get pods` show a minute later?',
      stepRef: 'owners',
      setup: withApi,
      run: ['kubectl delete deployment sprout-api'],
      seconds: 60,
      options: [
        {
          id: 'none',
          text: 'No Pods at all',
          correct: true,
          explanation:
            'Right. The ReplicaSet is owned by the Deployment, and the Pods by the ReplicaSet. The garbage collector deletes each once its owner is gone.',
        },
        {
          id: 'kept',
          text: 'The same 3 Pods, still running: only the Deployment was deleted',
          explanation:
            "Owned objects don't outlive their owner by default. Once the Deployment is gone, the garbage collector deletes its ReplicaSet, and then the ReplicaSet's Pods.",
        },
        {
          id: 'new',
          text: '3 new Pods: the ReplicaSet replaces them',
          explanation: 'The ReplicaSet is deleted too, so nothing is left to make replacements.',
        },
      ],
      outcome: (state) =>
        live(state).length === 0 ? 'none' : listObjects(state, 'ReplicaSet').length ? 'new' : 'kept',
    },
    {
      id: 'adopt',
      kind: 'predict',
      prompt:
        '`web-1` is a hand-made Pod with the label `app=sprout-web`. You apply a sprout-web Deployment with `replicas: 2` and the selector `app: sprout-web`. How many Pods labelled `app=sprout-web` are there 30 seconds later?',
      stepRef: 'write',
      setup: withBareWeb,
      run: ['kubectl apply -f sprout-web.yaml'],
      seconds: 30,
      options: [
        {
          id: 'three',
          text: 'Three: web-1 and two new Pods',
          correct: true,
          explanation:
            "Right. The Deployment's ReplicaSet also selects on its pod-template-hash label, which web-1 doesn't have, so it makes two Pods of its own and leaves web-1 alone.",
        },
        {
          id: 'two',
          text: 'Two: web-1 is adopted, and one new Pod is made',
          explanation:
            "A ReplicaSet does adopt matching Pods that have no controller owner, but a Deployment's ReplicaSet also requires its pod-template-hash label. web-1 doesn't have it.",
        },
        {
          id: 'replaced',
          text: 'Two: web-1 is deleted and two new Pods are made',
          explanation:
            "Nothing deletes web-1: no controller owns it, and the Deployment's ReplicaSet also selects on `pod-template-hash`, which web-1 doesn't have.",
        },
      ],
      outcome: (state) => {
        const web = live(state).filter((p) => p.metadata.labels?.app === 'sprout-web');
        if (web.length === 3) return 'three';
        return web.some((p) => p.metadata.name === 'web-1') ? 'two' : 'replaced';
      },
    },
    {
      id: 'fix-template',
      kind: 'fix',
      mode: 'yaml',
      prompt:
        "Applying this Deployment fails: the API server answers that `spec.template.metadata.labels` is invalid because the selector does not match the template's labels. Fix it so the Deployment runs 2 Pods.",
      stepRef: 'write',
      setup: () => createState({ seed: 83, images: sproutwiseImages() }),
      file: 'sprout-web.yaml',
      initial: webDeployment(2, 'web'),
      seconds: 30,
      check: (state) => deploymentReady(state, 'sprout-web', 2),
      reference: webDeployment(2),
      explanation:
        "The template's labels must match the selector, or the Deployment's Pods wouldn't count as its own. Change the template's label to `app: sprout-web`. Changing the selector to `app: web` would work too, since the Deployment doesn't exist yet (afterwards its selector can't change), but `app=sprout-web` is the label the website's Pods already use.",
    },
    {
      id: 'why-deployment',
      kind: 'choice',
      prompt: 'A ReplicaSet already keeps Pods running. Why do you normally write a Deployment instead?',
      stepRef: 'replicaset',
      options: [
        {
          id: 'change',
          text: 'When you change the Pod template, a Deployment replaces the Pods with new ones from a new ReplicaSet for you',
          correct: true,
          explanation:
            'Right. A ReplicaSet never changes the Pods it already has. A Deployment creates a new ReplicaSet for the new template, which creates new Pods while the old ReplicaSet deletes its own (lesson 9).',
        },
        {
          id: 'spread',
          text: 'A Deployment spreads its Pods across nodes; a ReplicaSet puts them all on one node',
          explanation:
            'Neither one picks nodes: the scheduler does that for every Pod (lesson 5), whoever created it. The Deployment’s extra is handling changes to the template.',
        },
        {
          id: 'scale',
          text: "Only a Deployment's number of Pods can be changed after it's created",
          explanation:
            "A ReplicaSet's replicas can be changed too, and it then creates or deletes Pods to match. The Deployment's extra is handling changes to the template.",
        },
      ],
    },
  ],
};
