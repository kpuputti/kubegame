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

/** How long node-3 has been unplugged when the puzzle opens: the Pod there is replaced about 80 s later. */
export const DOWN_FOR = 270;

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

let startPods: Set<string> | undefined;

/** sprout-api Pods that weren't there when the puzzle opened: the control plane's replacements. */
function replacements(state: SimState): string[] {
  startPods ??= new Set(sproutPods(drill(5, DOWN_FOR)).map((p) => p.metadata.name));
  return sproutPods(state)
    .map((p) => p.metadata.name)
    .filter((n) => !startPods!.has(n));
}

/** Three ready sprout-api Pods, none of them on node-3. */
function movedOff(state: SimState): boolean {
  const ready = readyPodsWith(state, { app: 'sprout-api' });
  return ready.length === 3 && ready.every((p) => p.spec.nodeName !== DOWN_NODE);
}

export const puzzle: PuzzleDef = {
  title: 'Fire drill',
  brief:
    `Kit unplugged \`${DOWN_NODE}\` four and a half minutes ago, on purpose. ` +
    `Ask the cluster what it knows about \`${DOWN_NODE}\`, wait for the control plane to replace the test sprout-api Pod that ran there, and find out from the new Pod's events which parts placed and started it. ` +
    `Then plug \`${DOWN_NODE}\` back in (the button unlocks once the replacement is running) and check that the cluster tidies up after itself. ` +
    'Tick "Control plane" above the diagram to watch each kubectl command travel; the Reasoning log shows what the controllers do on their own. The speed control above the diagram makes the waiting shorter.',
  setup: () => drill(5, DOWN_FOR),
  enabled: { kubectl: true, docker: false },
  controlPlane: true,
  actions: [
    {
      label: `Plug ${DOWN_NODE} back in`,
      line: POWER_ON,
      // Plugged in before the eviction, node-3 keeps its Pod and the "moved" goal could never be met.
      availableWhen: movedOff,
      waitLabel: `Available once the control plane has replaced ${DOWN_NODE}'s Pod`,
    },
  ],
  goals: [
    {
      id: 'conditions',
      label: `You read ${DOWN_NODE}'s conditions with kubectl describe`,
      check: (ctx) => ran(ctx, new RegExp(`^kubectl\\s+describe\\s+(nodes?|no)(\\s+|/)${DOWN_NODE}\\b`)),
    },
    {
      id: 'moved',
      label: `Three sprout-api Pods are ready, none of them on ${DOWN_NODE} (the old one may still show Terminating)`,
      check: ({ state }) => movedOff(state),
    },
    {
      id: 'trail',
      label:
        "You read the replacement Pod's events, by its name (kubectl describe pod, or get events filtered by name): who scheduled it, and who started it",
      check: ({ state, history }) => {
        const names = replacements(state);
        return history.some(
          (h) =>
            h.exitCode === 0 &&
            /^kubectl\s+(get\s+(events?|ev)\b|describe\s+(pods?|po)\b)/.test(h.command) &&
            names.some((n) => h.command.includes(n)),
        );
      },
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
    `Run \`kubectl get pods -o wide\` every so often. Once a new Pod is running on another node, the "Plug ${DOWN_NODE} back in" button unlocks. \`kubectl describe pod\` with that Pod's name shows its events, with who wrote each one in the From column. (If the node already had the image, there's no Pulling event.)`,
    `Run \`kubectl describe node ${DOWN_NODE}\`. Wait about a minute and a half (or speed up time), until \`kubectl get pods -o wide\` shows a new Pod on another node. ` +
      `Run \`kubectl describe pod\` followed by that Pod's name (copy it from the list). Then press "Plug ${DOWN_NODE} back in" and wait until the Terminating Pod is gone.`,
  ],
  suggestions: ['kubectl get nodes', `kubectl describe node ${DOWN_NODE}`, 'kubectl get pods -o wide'],
  win: [
    {
      who: 'theo',
      text: 'So the scheduler picked a node, the kubelet started the Pod, and every step went through the API server.',
    },
    {
      who: 'rosa',
      text: "A dead machine is a six-minute wobble now, not a four-hour outage. I'm telling everyone!",
    },
    { who: 'kit', text: "Then the cluster's ready. Tomorrow the real sprout-api moves in." },
  ],
  solution: [
    'kubectl get nodes',
    `kubectl describe node ${DOWN_NODE}`,
    '@wait 90',
    'kubectl get pods -o wide',
    'kubectl get events --field-selector involvedObject.name=sprout-api-869c5749bf-l75nq',
    POWER_ON,
    '@wait 40',
    'kubectl get pods -o wide',
  ],
};
