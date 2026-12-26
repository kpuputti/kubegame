import { nodeReady, noManualPodDeletes, ran, readyPodsWith } from '../../../lessons/goals';
import { advanceBy, runLines } from '../../../lessons/scenario';
import type { PuzzleDef } from '../../../lessons/types';
import { isTerminating } from '../../../sim/kinds/pod';
import { createState } from '../../../sim/state';
import { listObjects } from '../../../sim/store';
import type { SimState } from '../../../sim/types';
import { sproutwiseImages } from '../../images';
import { sproutApiDeployment } from '../../manifests';

export const FILE = 'sprout-api.yaml';
export const DOWN_NODE = 'node-3';
const POWER_ON = `@node-up ${DOWN_NODE}`;

/** How long node-3 has been unplugged when the puzzle opens: the Pod there is replaced about 30 s later. */
export const DOWN_FOR = 320;

/** Kit's cluster: three sprout-api 1.1 Pods, one per node, and then node-3 unplugged. */
export function drill(seed: number, downFor: number): SimState {
  const start = createState({
    seed,
    images: sproutwiseImages(),
    files: { [FILE]: sproutApiDeployment(3, '1.1') },
  });
  return advanceBy(
    runLines(start, [`kubectl apply -f ${FILE}`, '@wait 20', `@node-down ${DOWN_NODE}`]).state,
    downFor,
  );
}

const sproutPods = (state: SimState) =>
  listObjects(state, 'Pod').filter((p) => p.metadata.labels?.['app'] === 'sprout-api');

/** Three ready sprout-api Pods, none of them on node-3. */
function movedOff(state: SimState): boolean {
  const ready = readyPodsWith(state, { app: 'sprout-api' });
  return ready.length === 3 && ready.every((p) => p.spec.nodeName !== DOWN_NODE);
}

export const puzzle: PuzzleDef = {
  title: 'Fire drill',
  brief:
    `Kit unplugged \`${DOWN_NODE}\` a little over five minutes ago, on purpose. ` +
    `Ask the cluster what it knows about \`${DOWN_NODE}\`, and wait for the control plane to replace the sprout-api Pod that ran there. ` +
    `Then plug \`${DOWN_NODE}\` back in and check that the cluster tidies up after itself. Tick "Control plane" above the diagram to watch each command travel.`,
  setup: () => drill(5, DOWN_FOR),
  enabled: { kubectl: true, docker: false },
  controlPlane: true,
  actions: [{ label: `Plug ${DOWN_NODE} back in`, line: POWER_ON }],
  goals: [
    {
      id: 'conditions',
      label: `You read ${DOWN_NODE}'s conditions with kubectl describe`,
      check: (ctx) => ran(ctx, new RegExp(`^kubectl\\s+describe\\s+(nodes?|no)(\\s+|/)${DOWN_NODE}\\b`)),
    },
    {
      id: 'moved',
      label: `Three sprout-api Pods are ready, none of them on ${DOWN_NODE}`,
      check: ({ state }) => movedOff(state),
    },
    {
      id: 'back',
      label: `${DOWN_NODE} is Ready again, and no sprout-api Pod is left Terminating`,
      check: ({ state }) => nodeReady(state, DOWN_NODE) && !sproutPods(state).some(isTerminating),
    },
  ],
  rules: [noManualPodDeletes],
  hints: [
    `\`kubectl get nodes\` gives one word about each node. \`kubectl describe node\` followed by a node's name gives the details: look at Conditions and Taints.`,
    `Run \`kubectl get pods -o wide\` every so often. Once a new Pod runs on another node and the old one on ${DOWN_NODE} says Terminating, press the "Plug ${DOWN_NODE} back in" button.`,
    `Run \`kubectl describe node ${DOWN_NODE}\`. Wait about half a minute until \`kubectl get pods -o wide\` shows a replacement Pod on another node, then press "Plug ${DOWN_NODE} back in" and wait until the Terminating Pod is gone. ` +
      'If you plugged it in before the replacement appeared, press Reset and try again.',
  ],
  suggestions: ['kubectl get nodes', `kubectl describe node ${DOWN_NODE}`, 'kubectl get pods -o wide'],
  win: [
    {
      who: 'theo',
      text: 'So the scheduler picks, the kubelet runs, and the API server is the only one anybody talks to.',
    },
    {
      who: 'rosa',
      text: 'And a dead machine is a five-minute wobble, not a four-hour outage. I can work with that.',
    },
    { who: 'kit', text: "Then the cluster's ready. Tomorrow sprout-api moves in." },
  ],
  solution: [
    'kubectl get nodes',
    `kubectl describe node ${DOWN_NODE}`,
    '@wait 40',
    'kubectl get pods -o wide',
    POWER_ON,
    '@wait 40',
    'kubectl get pods -o wide',
  ],
};
