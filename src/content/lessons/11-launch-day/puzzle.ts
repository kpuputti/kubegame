import { deploymentReady, nodeReady, serviceServesDeployment } from '../../../lessons/goals';
import { advanceBy, runLines } from '../../../lessons/scenario';
import type { PuzzleDef } from '../../../lessons/types';
import { normaliseImageRef } from '../../../sim/images';
import { createState } from '../../../sim/state';
import { getObject, listObjects } from '../../../sim/store';
import { SPROUT_API, sproutwiseImages } from '../../images';
import {
  sproutApiDeployment,
  sproutApiService,
  sproutWebDeployment,
  sproutWebNodePort,
} from '../../manifests';

const API_FILE = 'sprout-api.yaml';
const SERVICES_FILE = 'services.yaml';
const DOWN_NODE = 'node-3';
const LINK_PORT = 30080;
const GOOD = `${SPROUT_API}:2.0`;

const SERVICES = `${sproutApiService()}---\n${sproutWebNodePort(LINK_PORT)}`;
/** Theo's "tidy-up": the website Service now selects app=web, which no Pod has. */
export const TIDIED_SERVICES = SERVICES.replace(/selector:\n {4}app: sprout-web/, 'selector:\n    app: web');
/** Theo's file for this morning's release: a tag that was never pushed. */
export const THEOS_API_FILE = sproutApiDeployment(5, '2.1');

export const puzzle: PuzzleDef = {
  title: 'Launch day',
  brief:
    'The radio presenter arrives in a few minutes and the website is down. Three things went wrong this morning; find each one before you change anything. ' +
    `Rosa's laptop opens \`http://172.18.0.2:${LINK_PORT}\` (node-1's address on the office network): keep that port. ` +
    'If a machine has lost power, the button below plugs it back in. ' +
    `Check with \`curl\` that the link loads the plant list, and fix \`${API_FILE}\` so that applying it again won't bring the broken release back.`,
  setup: () => {
    const files = {
      [API_FILE]: sproutApiDeployment(5, '2.0'),
      'sprout-web.yaml': sproutWebDeployment(2, '1.1', 'http://sprout-api'),
      [SERVICES_FILE]: SERVICES,
    };
    const start = createState({ seed: 11, images: sproutwiseImages(), files });
    const running = advanceBy(
      runLines(start, [
        `kubectl apply -f ${API_FILE}`,
        'kubectl apply -f sprout-web.yaml',
        `kubectl apply -f ${SERVICES_FILE}`,
      ]).state,
      60,
    );
    const morning = runLines(
      running,
      [
        `@write ${API_FILE}`,
        `kubectl apply -f ${API_FILE}`,
        `@write ${SERVICES_FILE}`,
        `kubectl apply -f ${SERVICES_FILE}`,
        `@node-down ${DOWN_NODE}`,
      ],
      { files: { [API_FILE]: THEOS_API_FILE, [SERVICES_FILE]: TIDIED_SERVICES } },
    );
    return advanceBy(morning.state, 90);
  },
  enabled: { kubectl: true, docker: false },
  editor: [
    { path: SERVICES_FILE, content: TIDIED_SERVICES },
    { path: API_FILE, content: THEOS_API_FILE },
  ],
  controlPlane: true,
  actions: [{ label: `Plug ${DOWN_NODE} back in`, line: `@node-up ${DOWN_NODE}` }],
  goals: [
    {
      id: 'node',
      label: `${DOWN_NODE} is back and Ready`,
      check: ({ state }) => nodeReady(state, DOWN_NODE),
    },
    {
      id: 'api',
      label: 'sprout-api runs 5 ready Pods on an image that exists (2.0)',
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
      id: 'link',
      label: `The NodePort Service on port ${LINK_PORT} sends requests to the website's Pods, and they answer`,
      check: ({ state }) =>
        listObjects(state, 'Service').some(
          (s) =>
            s.spec.type === 'NodePort' &&
            s.spec.ports.some((p) => p.nodePort === LINK_PORT) &&
            serviceServesDeployment(state, s, 'sprout-web'),
        ),
    },
    {
      id: 'file',
      label: `${API_FILE} asks for 2.0, so applying it won't bring the broken release back`,
      check: ({ state }) => {
        const text = state.files[API_FILE] ?? '';
        return text.includes(GOOD) && !text.includes(`${SPROUT_API}:2.1`);
      },
    },
    {
      id: 'curl',
      label: `You loaded the plant list through Rosa's link: curl to a node's IP on port ${LINK_PORT}`,
      check: ({ history }) =>
        history.some(
          (h) =>
            h.exitCode === 0 &&
            new RegExp(`^curl\\s.*:${LINK_PORT}\\b`).test(h.command) &&
            h.output.includes('Fern: water today'),
        ),
    },
  ],
  hints: [
    'Start with the machines and work up: `kubectl get nodes`, `kubectl get deployments`, `kubectl get pods -o wide`, then `kubectl describe` on whatever looks wrong. For the website, `kubectl describe service sprout-web`: does its Endpoints line list any Pod addresses?',
    `Three problems: the sprout-web Service selects \`app=web\`, while the website's Pods are labelled \`app=sprout-web\` (\`kubectl get pods --show-labels\`); that one is the outage. sprout-api's new Pods can't pull \`sprout-api:2.1\` (the registry has 2.0), but the old Pods keep serving (lesson 9); the rollout had just started removing one old Pod (with 5 replicas, maxUnavailable is 1). And ${DOWN_NODE} is NotReady (lesson 4: someone has to plug it back in); sprout-api can't reach 5 ready Pods until it's back, or until its Pods there are replaced about 5 minutes after it turned NotReady.`,
    `In \`${SERVICES_FILE}\`, change the sprout-web Service's selector to \`app: sprout-web\` and press Apply, then run \`curl http://172.18.0.2:${LINK_PORT}\`: the site is back. Press "Plug ${DOWN_NODE} back in". In \`${API_FILE}\`, change \`2.1\` to \`2.0\` and press Apply, and wait until \`kubectl rollout status deployment/sprout-api\` says the rollout finished.`,
  ],
  win: [
    { who: 'rosa', text: 'The presenter opened the plant list live on air, and she loved it! We launched!' },
    {
      who: 'theo',
      text: 'I\'m adding "check the tag exists" and "check the Service\'s endpoints" to my release list.',
    },
    { who: 'pebble', text: 'uptime 41 days. neighbour: back online' },
    {
      who: 'kit',
      text: 'You looked first, fixed one part at a time, and kept the files in step: from one laptop to a cluster that got through launch day. A real launch would put a load balancer in front, so anyone can reach the site and the link doesn’t depend on one machine.',
    },
  ],
  suggestions: ['kubectl get nodes', 'kubectl get deployments', 'kubectl get pods -o wide'],
  solution: [
    `@write ${SERVICES_FILE}`,
    `kubectl apply -f ${SERVICES_FILE}`,
    `curl http://172.18.0.2:${LINK_PORT}`,
    `@node-up ${DOWN_NODE}`,
    `@write ${API_FILE}`,
    `kubectl apply -f ${API_FILE}`,
    'kubectl rollout status deployment/sprout-api',
  ],
  solutionFiles: {
    [SERVICES_FILE]: SERVICES,
    [API_FILE]: sproutApiDeployment(5, '2.0'),
  },
};
