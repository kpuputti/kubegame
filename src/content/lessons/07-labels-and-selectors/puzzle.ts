import { selectedExactly } from '../../../lessons/goals';
import { advanceBy, runLines } from '../../../lessons/scenario';
import type { PuzzleDef, Rule } from '../../../lessons/types';
import { normaliseImageRef } from '../../../sim/images';
import { isTerminating } from '../../../sim/kinds/pod';
import { createState } from '../../../sim/state';
import { listObjects } from '../../../sim/store';
import type { SimState } from '../../../sim/types';
import { SPROUT_API, SPROUT_WEB, sproutwiseImages } from '../../images';

const WEB = `${SPROUT_WEB}:1.0`;

/** The Pods Theo started by hand last night. Their names don't all tell the truth. */
const SETUP = [
  `kubectl run web-1 --image=${WEB}`,
  `kubectl run web-2 --image=${WEB} --labels=app=sprout-wbe`,
  `kubectl run web-old --image=${SPROUT_API}:1.0 --labels=app=sprout-web`,
  `kubectl run api-test --image=${SPROUT_API}:1.1 --labels=app=sprout-api,tier=backend`,
  `kubectl run api-2 --image=${WEB}`,
];

/** Which app a Pod really runs, read from its image. */
const appOf = (image: string | undefined): string | undefined => {
  if (!image) return undefined;
  const ref = normaliseImageRef(image);
  if (ref.startsWith(`${SPROUT_WEB}:`)) return 'sprout-web';
  if (ref.startsWith(`${SPROUT_API}:`)) return 'sprout-api';
  return undefined;
};

const livePods = (state: SimState) => listObjects(state, 'Pod').filter((p) => !isTerminating(p));

/** Every Pod running `app` has the label app=<app>, and no other Pod does. */
const labelledRight = (state: SimState, app: string) => {
  const pods = livePods(state);
  return (
    pods.some((p) => appOf(p.spec.containers[0]?.image) === app) &&
    pods.every((p) => (appOf(p.spec.containers[0]?.image) === app) === (p.metadata.labels?.app === app))
  );
};

const WEB_PODS = ['web-1', 'web-2', 'api-2'];

/** Each Pod's image at the start. */
const START_IMAGES: Record<string, string> = {
  'web-1': WEB,
  'web-2': WEB,
  'web-old': `${SPROUT_API}:1.0`,
  'api-test': `${SPROUT_API}:1.1`,
  'api-2': WEB,
};

/**
 * Only labels may change: the same five Pods, running the same images. Judged
 * by what happened, not by the command used, so `kubectl label` and a
 * re-applied manifest both work.
 */
const onlyLabels: Rule = {
  id: 'only-labels',
  label: 'Only change labels: keep the same five Pods and their images',
  broken: ({ state, history }) => {
    const replaced = history.find(
      (h) =>
        h.exitCode === 0 &&
        !/--dry-run/.test(h.command) &&
        h.calls.some((c) => c.kind === 'Pod' && (c.verb === 'create' || c.verb === 'delete')),
    );
    if (replaced)
      return `\`${replaced.command}\` created or deleted a Pod. Press Reset, and only change labels.`;
    const changed = livePods(state).find((p) => {
      const was = START_IMAGES[p.metadata.name];
      const now = p.spec.containers[0]?.image;
      return was !== undefined && now !== undefined && normaliseImageRef(now) !== normaliseImageRef(was);
    });
    return changed
      ? `${changed.metadata.name} runs a different image now. Press Reset, and only change labels.`
      : undefined;
  },
};

export const puzzle: PuzzleDef = {
  title: 'Sort the Pods',
  brief:
    'Theo started five Pods by hand, and their names and labels are a mess. ' +
    'Give every Pod that runs the `sprout-web` image the label `app=sprout-web`, and every Pod that runs `sprout-api` the label `app=sprout-api`. ' +
    "Then show Rosa the website's Pods with one `kubectl get pods -l …` command. Don't trust the names: check what image each Pod really runs.",
  setup: () => {
    const start = createState({ seed: 7, images: sproutwiseImages() });
    return advanceBy(runLines(start, SETUP).state, 60);
  },
  enabled: { kubectl: true, docker: false },
  goals: [
    {
      id: 'web',
      label: 'Every Pod running sprout-web is labelled app=sprout-web (and no other Pod is)',
      check: ({ state }) => labelledRight(state, 'sprout-web'),
    },
    {
      id: 'api',
      label: 'Every Pod running sprout-api is labelled app=sprout-api (and no other Pod is)',
      check: ({ state }) => labelledRight(state, 'sprout-api'),
    },
    {
      id: 'list',
      label: "List exactly the website's Pods with a label selector (kubectl get pods -l …)",
      check: (ctx) => selectedExactly(ctx, WEB_PODS),
    },
  ],
  rules: [onlyLabels],
  hints: [
    'The names can lie. `kubectl describe pod web-old` shows the Image that Pod really runs, under Containers: check all five (plain `kubectl describe pods` shows them all at once). `kubectl get pods --show-labels` shows their labels.',
    'Three Pods run sprout-web and two run sprout-api. Two Pods already have an `app` label with the wrong value: changing a label a Pod already has needs `--overwrite`.',
    'Run `kubectl label pod web-1 app=sprout-web`, `kubectl label pod api-2 app=sprout-web`, `kubectl label pod web-2 app=sprout-web --overwrite` and `kubectl label pod web-old app=sprout-api --overwrite`. ' +
      'Then `kubectl get pods -l app=sprout-web`.',
  ],
  win: [
    { who: 'rosa', text: 'Three website Pods, one command. I can read this!' },
    {
      who: 'theo',
      text: 'web-old was running the API all along, and api-2 was the website. I take no questions.',
    },
    {
      who: 'kit',
      text: 'Names can lie; labels are what selectors see. Get them right, and the cluster can find your Pods too.',
    },
  ],
  suggestions: [
    'kubectl get pods --show-labels',
    'kubectl describe pod web-old',
    'kubectl get pods -l app=sprout-web',
  ],
  solution: [
    'kubectl get pods --show-labels',
    'kubectl describe pod web-old',
    'kubectl label pod web-1 app=sprout-web',
    'kubectl label pod api-2 app=sprout-web',
    'kubectl label pod web-2 app=sprout-web --overwrite',
    'kubectl label pod web-old app=sprout-api --overwrite',
    'kubectl get pods -l app=sprout-web',
  ],
};
