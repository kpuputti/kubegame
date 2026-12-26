import { serviceServesDeployment } from '../../../lessons/goals';
import { advanceBy, runLines } from '../../../lessons/scenario';
import type { QuizDef } from '../../../lessons/types';
import { createState } from '../../../sim/state';
import { getObject } from '../../../sim/store';
import { sproutwiseImages } from '../../images';
import {
  sproutApiDeployment,
  sproutApiService,
  sproutWebDeployment,
  sproutWebNodePort,
} from '../../manifests';

/** sprout-api (3 × 2.0) running, with the given Service manifest applied. */
const apiWith =
  (seed: number, service: string, more: Record<string, string> = {}) =>
  () => {
    const files = { 'sprout-api.yaml': sproutApiDeployment(3, '2.0'), 'service.yaml': service, ...more };
    const start = createState({ seed, images: sproutwiseImages(), files });
    return advanceBy(
      runLines(
        start,
        Object.keys(files).map((f) => `kubectl apply -f ${f}`),
      ).state,
      30,
    );
  };

const TEST_POD = 'kubectl run test --image=busybox:1.37 --rm -i --restart=Never --';

export const quiz: QuizDef = {
  questions: [
    {
      id: 'why-broke',
      kind: 'choice',
      prompt:
        "sprout-web's `API_URL` held one sprout-api Pod's IP, and the website worked. After the 2.0 rollout it couldn't reach the API. Why?",
      stepRef: 'pod-ips',
      options: [
        {
          id: 'replaced',
          text: 'The rollout replaced every sprout-api Pod, and the new Pods have new IPs',
          correct: true,
          explanation:
            'Right. A rolling update creates new Pods and deletes the old ones. A Pod’s IP belongs to that Pod, so the old address no longer leads anywhere.',
        },
        {
          id: 'port',
          text: 'Version 2.0 of sprout-api listens on a different port',
          explanation:
            'sprout-api 2.0 still listens on 8080. The problem is the address: the Pod that had it is gone.',
        },
        {
          id: 'moved',
          text: 'The Pod moved to another node and took a new IP with it',
          explanation:
            "Pods don't move between nodes. A Pod stays on its node until it's deleted; a replacement is a new Pod, scheduled again, with its own new IP.",
        },
      ],
    },
    {
      id: 'no-endpoints',
      kind: 'predict',
      prompt:
        'This Service is called `sprout-api`, but its selector is `app: api`, and the sprout-api Pods are labelled `app=sprout-api`. What happens when a Pod runs `wget -qO- http://sprout-api`?',
      stepRef: 'service',
      setup: apiWith(101, sproutApiService().replace('app: sprout-api', 'app: api')),
      run: [`${TEST_POD} wget -qO- http://sprout-api`],
      expectsError: true,
      seconds: 10,
      options: [
        {
          id: 'refused',
          text: 'The name resolves, but the connection is refused: the Service has no endpoints',
          correct: true,
          explanation:
            'Right. The Service exists, so its name resolves to its cluster IP. But no Pod matches `app=api`, so it has no endpoints, and the connection is refused. `kubectl describe service sprout-api` shows an empty Endpoints line.',
        },
        {
          id: 'bad-address',
          text: 'wget reports a bad address: the name sprout-api doesn’t resolve',
          explanation:
            'The DNS name comes from the Service’s own name, and that Service exists. What’s missing is Pods behind it: its selector matches none.',
        },
        {
          id: 'works',
          text: 'It answers: the Service name matches the Pods’ names',
          explanation:
            "A Service finds its Pods by label, never by name. With `app: api`, it doesn't find the sprout-api Pods.",
        },
      ],
      outcome: (state) => {
        const ep = getObject(state, 'Endpoints', 'sprout-api');
        const addresses = (ep?.subsets ?? []).flatMap((s) => s.addresses ?? []);
        return getObject(state, 'Service', 'sprout-api')
          ? addresses.length
            ? 'works'
            : 'refused'
          : 'bad-address';
      },
    },
    {
      id: 'ports',
      kind: 'choice',
      prompt:
        'The `sprout-api` Service has `port: 80` and `targetPort: 8080`. From a Pod in the same namespace, which URL reaches the API?',
      stepRef: 'dns',
      options: [
        {
          id: 'name',
          text: '`http://sprout-api`',
          correct: true,
          explanation:
            'Right. HTTP uses port 80 unless you say otherwise, which is the Service’s `port`. The Service forwards it to port 8080 on one of the Pods.',
        },
        {
          id: 'target',
          text: '`http://sprout-api:8080`',
          explanation:
            '8080 is the port on the Pods (`targetPort`). The Service itself only forwards its `port`, 80, so nothing answers on 8080 at the Service’s address.',
        },
        {
          id: 'pod-name',
          text: '`http://sprout-api-6dc6fb7d4c-5fs28`',
          explanation:
            'That’s a Pod’s name, and cluster DNS has names for Services, not for a Pod’s name. Even if it worked, that Pod could be replaced tomorrow.',
        },
      ],
    },
    {
      id: 'nodeport-fix',
      kind: 'fix',
      mode: 'yaml',
      prompt:
        'Rosa’s demo link doesn’t load, and your `curl` to the node port says it could not connect. The website’s Pods listen on port 3000. Fix this Service so the website answers on its node port.',
      stepRef: 'nodeport',
      setup: apiWith(104, sproutApiService(), {
        'sprout-web.yaml': sproutWebDeployment(2, '1.1', 'http://sprout-api'),
      }),
      file: 'sprout-web-service.yaml',
      initial: sproutWebNodePort(30080).replace('targetPort: 3000', 'targetPort: 80'),
      seconds: 10,
      check: (state) => {
        const svc = getObject(state, 'Service', 'sprout-web');
        return svc?.spec.type === 'NodePort' && serviceServesDeployment(state, svc, 'sprout-web');
      },
      reference: sproutWebNodePort(30080),
      explanation:
        '`targetPort` is the port on the Pods, and sprout-web listens on 3000. With `targetPort: 80`, every connection reaches a Pod on a port where nothing listens. `port: 80` and `nodePort: 30080` can stay as they are.',
    },
  ],
};
