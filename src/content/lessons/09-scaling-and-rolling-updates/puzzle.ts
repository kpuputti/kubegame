import { deploymentReady } from '../../../lessons/goals';
import { advanceBy, runLines } from '../../../lessons/scenario';
import type { PuzzleDef, Rule } from '../../../lessons/types';
import { normaliseImageRef } from '../../../sim/images';
import { createState } from '../../../sim/state';
import { getObject, listObjects } from '../../../sim/store';
import type { SimState } from '../../../sim/types';
import { SPROUT_API, sproutwiseImages } from '../../images';
import { sproutApiDeployment } from '../../manifests';

const FILE = 'sprout-api.yaml';
const GOOD = `${SPROUT_API}:2.0`;
/** Theo's typo: the registry's tags have no `v`. */
const TYPO = `${SPROUT_API}:v2.0`;

/** The highest revision number of sprout-api's ReplicaSets running `image` (undefined when none). */
function revisionOf(state: SimState, image: string): number | undefined {
  const revisions = listObjects(state, 'ReplicaSet')
    .filter(
      (rs) =>
        rs.metadata.ownerReferences?.some((r) => r.kind === 'Deployment' && r.name === 'sprout-api') &&
        normaliseImageRef(rs.spec.template.spec.containers[0]?.image ?? '') === normaliseImageRef(image),
    )
    .map((rs) => Number(rs.metadata.annotations?.['deployment.kubernetes.io/revision'] ?? 0));
  return revisions.length ? Math.max(...revisions) : undefined;
}

/** Let the Deployment replace Pods: no deleting its Pods or the Deployment itself. */
const keepServing: Rule = {
  id: 'keep-serving',
  label: "Let the Deployment do the work: don't delete sprout-api's Deployment or Pods",
  broken: ({ history }) => {
    const del = history.find(
      (h) =>
        h.exitCode === 0 &&
        h.calls.some(
          (c) =>
            c.verb === 'delete' &&
            ((c.kind === 'Deployment' && c.name === 'sprout-api') ||
              (c.kind === 'Pod' && c.name?.startsWith('sprout-api-'))),
        ),
    );
    return del
      ? `\`${del.command}\` deleted part of sprout-api by hand. Press Reset and let the Deployment replace Pods.`
      : undefined;
  },
};

export const puzzle: PuzzleDef = {
  title: 'Newsletter day',
  brief:
    'The newsletter traffic is here, and Theo started the 2.0 release a minute ago with `kubectl set image`. Its new Pod never got going. ' +
    'Kit wants a known-good state first: roll Theo’s stuck release back to 1.1. Then scale sprout-api to 5 replicas, ship 2.0 properly and watch the rollout finish. ' +
    'The registry has the tags `1.1` and `2.0`.',
  setup: () => {
    const start = createState({
      seed: 9,
      images: sproutwiseImages(),
      files: { [FILE]: sproutApiDeployment(3, '1.1') },
    });
    const run = runLines(start, [`kubectl apply -f ${FILE}`]);
    const deployed = advanceBy(run.state, 30);
    const typo = runLines(deployed, [`kubectl set image deployment/sprout-api sprout-api=${TYPO}`]);
    return advanceBy(typo.state, 60);
  },
  enabled: { kubectl: true, docker: false },
  editor: { path: FILE, content: sproutApiDeployment(3, '1.1') },
  goals: [
    {
      id: 'undo',
      label: "Theo's stuck release was rolled back to 1.1 (for example with kubectl rollout undo)",
      check: ({ state }) => {
        // Judged by the revision history, so any way back counts (undo, or applying the 1.1 file):
        // the 1.1 template came back after the broken v2.0 one.
        const typo = revisionOf(state, TYPO);
        const good = revisionOf(state, `${SPROUT_API}:1.1`);
        return typo !== undefined && good !== undefined && good > typo;
      },
    },
    {
      id: 'scale',
      label: 'sprout-api is scaled to 5 replicas',
      check: ({ state }) => getObject(state, 'Deployment', 'sprout-api')?.spec.replicas === 5,
    },
    {
      id: 'ship',
      label: 'All 5 sprout-api Pods run sprout-api:2.0 and are ready (the rollout has finished)',
      check: ({ state }) => {
        const image = getObject(state, 'Deployment', 'sprout-api')?.spec.template.spec.containers[0]?.image;
        return (
          image !== undefined &&
          normaliseImageRef(image) === normaliseImageRef(GOOD) &&
          deploymentReady(state, 'sprout-api', 5)
        );
      },
    },
    {
      id: 'status',
      label:
        'After your last change to sprout-api, you watched its rollout finish with kubectl rollout status',
      check: (ctx) => {
        const changedAt = ctx.history.findLastIndex(
          (h) =>
            h.exitCode === 0 &&
            h.calls.some(
              (c) =>
                c.verb !== 'get' && c.verb !== 'list' && c.kind === 'Deployment' && c.name === 'sprout-api',
            ),
        );
        return ctx.history.some(
          (h, i) =>
            i > changedAt &&
            h.exitCode === 0 &&
            /^kubectl\s+rollout\s+status\b/.test(h.command) &&
            h.output.includes('successfully rolled out'),
        );
      },
    },
  ],
  rules: [keepServing],
  hints: [
    'Start with `kubectl get pods` and `kubectl rollout history deployment/sprout-api`. Which image is the new Pod trying to pull? `kubectl describe pod` on it shows the error. (On a stuck rollout, `kubectl rollout status` waits until the progress deadline, 10 minutes without progress, unless you add `--timeout=30s`.)',
    'Three separate changes, in this order: `kubectl rollout undo` takes sprout-api back to the previous revision, 1.1. Plain undo goes one revision back: if you shipped 2.0 first, undo would bring back the broken v2.0, so undo first. `kubectl scale` sets the number of Pods, and `kubectl set image` ships 2.0 (the container is called `sprout-api`). Then `kubectl rollout status` waits for the rollout. Already shipped 2.0? Go straight back to 1.1 with `kubectl rollout undo deployment/sprout-api --to-revision=1`, or press Reset.',
    'From the start state (press Reset if needed): run `kubectl rollout undo deployment/sprout-api`, then `kubectl scale deployment sprout-api --replicas=5`, then ' +
      `\`kubectl set image deployment/sprout-api sprout-api=${GOOD}\`, and finally \`kubectl rollout status deployment/sprout-api\`.`,
  ],
  win: [
    { who: 'rosa', text: 'Photos are live, and the signup counter never stopped! Five Pods!' },
    { who: 'theo', text: "I'm writing the registry's tags on a sticky note. No more v." },
    {
      who: 'kit',
      text: 'Undo is one command away when a release goes wrong. Make sure sprout-api.yaml says 5 replicas and 2.0 before anyone applies it.',
    },
  ],
  suggestions: [
    'kubectl get pods',
    'kubectl rollout history deployment/sprout-api',
    'kubectl get rs',
    'kubectl get deployment sprout-api',
  ],
  solution: [
    'kubectl rollout undo deployment/sprout-api',
    'kubectl scale deployment sprout-api --replicas=5',
    `kubectl set image deployment/sprout-api sprout-api=${GOOD}`,
    'kubectl rollout status deployment/sprout-api',
    '@wait 5',
  ],
};
