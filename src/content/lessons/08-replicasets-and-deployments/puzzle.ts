import { deploymentReady, ran, useAManifest } from '../../../lessons/goals';
import { advanceBy, runLines } from '../../../lessons/scenario';
import type { PuzzleDef } from '../../../lessons/types';
import { normaliseImageRef } from '../../../sim/images';
import { isTerminating } from '../../../sim/kinds/pod';
import { createState } from '../../../sim/state';
import { getObject, listObjects } from '../../../sim/store';
import type { SimState } from '../../../sim/types';
import { SPROUT_WEB, sproutwiseImages } from '../../images';
import { sproutApiDeployment } from '../../manifests';

const FILE = 'sprout-web.yaml';
const IMAGE = `${SPROUT_WEB}:1.0`;

const manifest = (templateApp: string) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: sprout-web
spec:
  replicas: 3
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
          image: ${IMAGE}
`;

/** Theo's draft: the template's label doesn't match the selector. */
const THEOS_DRAFT = manifest('web');

/** Is this Pod owned (as controller) by a ReplicaSet that the sprout-web Deployment owns? */
const ownedBySproutWeb = (state: SimState, podName: string): boolean => {
  const pod = getObject(state, 'Pod', podName);
  const rsRef = pod?.metadata.ownerReferences?.find((r) => r.controller && r.kind === 'ReplicaSet');
  if (!rsRef) return false;
  const rs = getObject(state, 'ReplicaSet', rsRef.name);
  return (
    rs?.metadata.ownerReferences?.some(
      (r) => r.controller && r.kind === 'Deployment' && r.name === 'sprout-web',
    ) ?? false
  );
};

/** Live Pods running the website image, whatever their labels. */
const webPods = (state: SimState) =>
  listObjects(state, 'Pod').filter(
    (p) =>
      !isTerminating(p) &&
      p.spec.containers.some((c) => normaliseImageRef(c.image) === normaliseImageRef(IMAGE)),
  );

/** A command that shows a sprout-api Pod's owner: describe pod(s), or get pod … -o yaml/json. */
const OWNER_COMMAND =
  /^kubectl\s+(describe\s+(pods?|po)(\s*$|[\s/]+sprout-api-)|get\s+(pods?|po)[\s/]+sprout-api-\S+\s+(-o\s*|--output[=\s])(yaml|json)\s*$)/;

export const puzzle: PuzzleDef = {
  title: 'Hire a watcher',
  brief:
    'Two hand-made website Pods are left, `web-1` and `api-2`, and nothing will replace them. ' +
    "First check who owns one of sprout-api's Pods (`kubectl describe pod`, Controlled By). " +
    `Then give the website a Deployment: Theo's draft is open in the editor as \`${FILE}\`. Keep the website's label, \`app=sprout-web\`. ` +
    "Once it runs 3 Pods, remove the hand-made ones, and delete one of the Deployment's Pods to see it come back.",
  setup: () => {
    const start = createState({
      seed: 8,
      images: sproutwiseImages(),
      files: { 'sprout-api.yaml': sproutApiDeployment(3, '1.1'), [FILE]: THEOS_DRAFT },
    });
    const run = runLines(start, [
      'kubectl apply -f sprout-api.yaml',
      `kubectl run web-1 --image=${IMAGE} --labels=app=sprout-web`,
      `kubectl run api-2 --image=${IMAGE} --labels=app=sprout-web`,
    ]);
    return advanceBy(run.state, 60);
  },
  enabled: { kubectl: true, docker: false },
  editor: { path: FILE, content: THEOS_DRAFT },
  goals: [
    {
      id: 'owner',
      label: 'Find the owner of a sprout-api Pod (Controlled By in kubectl describe pod)',
      check: (ctx) => ran(ctx, OWNER_COMMAND),
    },
    {
      id: 'deployment',
      label: 'The sprout-web Deployment has 3 ready Pods running sprout-web:1.0',
      check: ({ state }) => {
        const image = getObject(state, 'Deployment', 'sprout-web')?.spec.template.spec.containers[0]?.image;
        return (
          image !== undefined &&
          normaliseImageRef(image) === normaliseImageRef(IMAGE) &&
          deploymentReady(state, 'sprout-web', 3)
        );
      },
    },
    {
      id: 'no-hand-made',
      label: 'Every Pod running the website image belongs to the Deployment (web-1 and api-2 are gone)',
      check: ({ state }) => {
        const pods = webPods(state);
        return pods.length > 0 && pods.every((p) => ownedBySproutWeb(state, p.metadata.name));
      },
    },
    {
      id: 'heal',
      label:
        "You deleted one of the Deployment's Pods (kubectl delete pod sprout-web-…), and it was replaced",
      check: (ctx) =>
        ctx.history.some(
          (h) =>
            h.exitCode === 0 &&
            h.calls.some((c) => c.verb === 'delete' && c.kind === 'Pod' && c.name?.startsWith('sprout-web-')),
        ) && deploymentReady(ctx.state, 'sprout-web', 3),
    },
  ],
  rules: [useAManifest],
  hints: [
    "Run `kubectl get pods`, then `kubectl describe pod` on one of the `sprout-api-…` Pods and look for Controlled By. For the website, press Apply: what does the error say about the selector and the template's labels?",
    "The label under `template.metadata.labels` must match `selector.matchLabels`, and the website's label is `app=sprout-web`. The Deployment's ReplicaSet won't adopt web-1 and api-2 (they have no `pod-template-hash` label), so delete them once its own Pods are ready.",
    `In the editor, change \`app: web\` to \`app: sprout-web\` under \`template\` and press Apply. When \`kubectl get deployment sprout-web\` shows 3/3, run \`kubectl delete pod web-1 api-2\`. ` +
      'Then delete one `sprout-web-…` Pod by name and run `kubectl get pods` until a replacement is ready.',
  ],
  win: [
    { who: 'theo', text: 'I deleted one and a new one was running before I finished my coffee.' },
    { who: 'rosa', text: "So the website looks after itself now? That's going in the investor update." },
    {
      who: 'kit',
      text: 'From now on, nothing important runs as a hand-made Pod. Everything gets a Deployment.',
    },
  ],
  suggestions: [
    'kubectl get pods',
    'kubectl get rs',
    `kubectl apply -f ${FILE}`,
    'kubectl get deployment sprout-web',
  ],
  solution: [
    'kubectl describe pod sprout-api-869c5749bf-7wcn8',
    `@write ${FILE}`,
    `kubectl apply -f ${FILE}`,
    '@wait 20',
    'kubectl delete pod web-1 api-2',
    'kubectl delete pod sprout-web-646575c586-6725d',
    '@wait 20',
  ],
  solutionFiles: { [FILE]: manifest('sprout-web') },
};
