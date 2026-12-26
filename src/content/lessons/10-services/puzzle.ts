import { deploymentReady, deploymentServes, serviceServesDeployment } from '../../../lessons/goals';
import { advanceBy, runLines } from '../../../lessons/scenario';
import type { PuzzleDef } from '../../../lessons/types';
import { envValue } from '../../../sim/images';
import { createState } from '../../../sim/state';
import { getObject, listObjects } from '../../../sim/store';
import { SPROUT_API, sproutwiseImages } from '../../images';
import {
  sproutApiDeployment,
  sproutApiService,
  sproutWebDeployment,
  sproutWebNodePort,
} from '../../manifests';

const WEB_FILE = 'sprout-web.yaml';
const SERVICES_FILE = 'services.yaml';

/** One sprout-api 1.1 Pod's address before the 2.0 rollout replaced it (puzzle.test.ts checks this). */
export const STALE_URL = 'http://10.244.2.2:8080';

/** Theo started the file with sprout-api's Service; the learner adds the website's NodePort Service. */
const SERVICES_START =
  "# Theo: here's sprout-api's Service. Add a line with only --- below it,\n" +
  "# then the website's NodePort Service.\n" +
  sproutApiService();

const IP_HOST = /^\d+\.\d+\.\d+\.\d+$/;

/** The host in sprout-web's API_URL, from its Deployment's Pod template. */
function apiHost(url: string | undefined): string | undefined {
  return url ? /^(?:https?:\/\/)?([^/:]+)/.exec(url)?.[1] : undefined;
}

export const puzzle: PuzzleDef = {
  title: 'Investor demo',
  brief:
    "The website's plant list says it can't reach the plant service: Theo's `sprout-web.yaml` points `API_URL` at one sprout-api Pod's IP, and that Pod was replaced in yesterday's 2.0 rollout. " +
    'Theo has started `services.yaml` with a Service for sprout-api. Create it, point the website at it by name, then open the website to the outside with a NodePort Service. ' +
    "Finish by loading the plant list from the terminal with `curl`, the way Rosa's laptop on the office network will. Both files are open in the editor.",
  setup: () => {
    const start = createState({
      seed: 10,
      images: sproutwiseImages(),
      files: {
        'sprout-api.yaml': sproutApiDeployment(5, '1.1'),
        [WEB_FILE]: sproutWebDeployment(2, '1.1', STALE_URL),
      },
    });
    const api = advanceBy(runLines(start, ['kubectl apply -f sprout-api.yaml']).state, 30);
    const web = advanceBy(runLines(api, [`kubectl apply -f ${WEB_FILE}`]).state, 30);
    // Theo updated the file after the release, so applying it keeps 2.0.
    const release = runLines(
      web,
      [`kubectl set image deployment/sprout-api sprout-api=${SPROUT_API}:2.0`, '@write sprout-api.yaml'],
      { files: { 'sprout-api.yaml': sproutApiDeployment(5, '2.0') } },
    );
    return advanceBy(release.state, 150);
  },
  enabled: { kubectl: true, docker: false },
  editor: [
    { path: WEB_FILE, content: sproutWebDeployment(2, '1.1', STALE_URL) },
    { path: SERVICES_FILE, content: SERVICES_START },
  ],
  goals: [
    {
      id: 'api-service',
      label: 'A Service called sprout-api sends requests to the sprout-api Pods, and they answer',
      check: ({ state }) => {
        const svc = getObject(state, 'Service', 'sprout-api');
        return svc !== undefined && serviceServesDeployment(state, svc, 'sprout-api');
      },
    },
    {
      id: 'by-name',
      label:
        "sprout-web's API_URL uses a Service name, not an IP, and every website Pod shows the plant list",
      check: ({ state }) => {
        const d = getObject(state, 'Deployment', 'sprout-web');
        const host = apiHost(envValue(d?.spec.template.spec.containers[0]?.env, 'API_URL'));
        return (
          d !== undefined &&
          host !== undefined &&
          !IP_HOST.test(host) &&
          deploymentReady(state, 'sprout-web', d.spec.replicas ?? 1) &&
          deploymentServes(state, 'sprout-web', 3000)
        );
      },
    },
    {
      id: 'nodeport',
      label: 'A NodePort Service sends requests to the sprout-web Pods, and they answer with the plant list',
      check: ({ state }) =>
        listObjects(state, 'Service').some(
          (s) => s.spec.type === 'NodePort' && serviceServesDeployment(state, s, 'sprout-web'),
        ),
    },
    {
      id: 'curl',
      label: 'You loaded the plant list from outside the cluster: curl to a node’s IP and the NodePort',
      check: ({ history }) =>
        history.some(
          (h) => h.exitCode === 0 && /^curl\s/.test(h.command) && h.output.includes('Fern: water today'),
        ),
    },
  ],
  hints: [
    'Run `kubectl get pods -o wide` and `kubectl get services`. Is there still a Pod at the address in `sprout-web.yaml`? A Service gives sprout-api an address that stays put, and a name in DNS.',
    "In `services.yaml`, below Theo's sprout-api Service, add `---` and a Service `sprout-web` with `type: NodePort` (selector `app: sprout-web`, `port: 80`, `targetPort: 3000`). Apply it. In `sprout-web.yaml`, set the value of `API_URL` to `http://sprout-api` and apply that too. `kubectl get services` shows the node port after `80:`, and `kubectl get nodes -o wide` the node IPs.",
    'Without files: `kubectl expose deployment sprout-api --port=80 --target-port=8080` and `kubectl expose deployment sprout-web --type=NodePort --port=80 --target-port=3000`. ' +
      'In the editor, change `http://10.244.2.2:8080` in `sprout-web.yaml` to `http://sprout-api` and press Apply. When `kubectl rollout status deployment/sprout-web` says the rollout finished, run `kubectl get services` and `curl http://172.18.0.2:PORT` with the number after `80:` for sprout-web.',
  ],
  win: [
    { who: 'rosa', text: 'The plant list loads on my laptop! The investor can see it first thing tomorrow.' },
    { who: 'theo', text: 'I replaced three API Pods to see if it breaks. It kept working every time.' },
    {
      who: 'kit',
      text: 'Pods come and go; the Service name stays. A NodePort is fine for a demo; bigger sites usually put a load balancer in front.',
    },
  ],
  suggestions: ['kubectl get pods -o wide', 'kubectl get services', 'kubectl get nodes -o wide'],
  solution: [
    `@write ${SERVICES_FILE}`,
    `kubectl apply -f ${SERVICES_FILE}`,
    `@write ${WEB_FILE}`,
    `kubectl apply -f ${WEB_FILE}`,
    'kubectl rollout status deployment/sprout-web',
    'curl http://172.18.0.2:30080',
  ],
  solutionFiles: {
    [SERVICES_FILE]: `${sproutApiService()}---\n${sproutWebNodePort(30080)}`,
    [WEB_FILE]: sproutWebDeployment(2, '1.1', 'http://sprout-api'),
  },
};
