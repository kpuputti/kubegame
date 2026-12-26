import { serviceServesDeployment } from '../../../lessons/goals';
import { advanceBy, runLines } from '../../../lessons/scenario';
import type { QuizDef } from '../../../lessons/types';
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
const BAD = `${SPROUT_API}:2.1`;

/** A fresh cluster with `files`, after applying each of them and waiting 30 seconds. */
function running(seed: number, files: Record<string, string>) {
  const start = createState({ seed, images: sproutwiseImages(), files });
  return advanceBy(
    runLines(
      start,
      Object.keys(files).map((f) => `kubectl apply -f ${f}`),
    ).state,
    30,
  );
}

export const quiz: QuizDef = {
  questions: [
    {
      id: 'node-down',
      kind: 'choice',
      prompt:
        'sprout-api runs one Pod on each of three nodes. node-2 lost power a minute ago. `kubectl get pods` still shows the Pod on node-2 as `1/1 Running`, but `kubectl get deployments` shows sprout-api `2/3`. Why do they disagree?',
      stepRef: 'look',
      options: [
        {
          id: 'last-report',
          text: 'The control plane marked the Pod not ready, but its READY and STATUS columns still show what node-2 last reported',
          correct: true,
          explanation:
            'Right. node-2’s kubelet has gone quiet, so nobody updates the container state. The control plane sets the Pod’s `Ready` condition to False (see `kubectl describe pod`), and the Deployment counts only ready Pods. That’s why triage starts with the nodes and the Deployments, not the Pod list.',
        },
        {
          id: 'replacing',
          text: 'The Deployment is already starting a replacement, and the 2 counts the Pods that finished starting',
          explanation:
            'There’s no replacement yet: the control plane waits about 5 minutes after the node turns NotReady before it evicts the Pod (lesson 4). The 3 is the Pods you asked for and the 2 is the ready ones.',
        },
        {
          id: 'stale',
          text: 'The Deployment’s count is out of date and will go back to 3/3 on its own',
          explanation:
            'The Deployment’s count is the up-to-date one. It’s the Pod list that shows old news, because node-2 can’t report anymore.',
        },
      ],
    },
    {
      id: 'no-endpoints',
      kind: 'choice',
      prompt:
        'The website’s Pods are all Running and ready, but `curl` to its NodePort can’t connect, and `kubectl describe service sprout-web` shows an empty Endpoints line. What is the most likely cause?',
      stepRef: 'follow',
      options: [
        {
          id: 'selector',
          text: 'The Service’s selector doesn’t match the labels on the website’s Pods',
          correct: true,
          explanation:
            'Right. A Service’s endpoints are the Pods its selector finds. Ready Pods but no endpoints means the selector finds none of them: compare it with `kubectl get pods --show-labels`.',
        },
        {
          id: 'image',
          text: 'The website’s image can’t be pulled',
          explanation:
            'Then the Pods wouldn’t be Running and ready. Here they are, so the Pods themselves are fine.',
        },
        {
          id: 'target-port',
          text: 'The Service’s `targetPort` is wrong',
          explanation:
            'With a wrong `targetPort`, the Pods are still endpoints, listed with the wrong port, and connections fail at the Pod. An empty Endpoints line means the Service found no Pods at all.',
        },
      ],
    },
    {
      id: 'outage',
      kind: 'choice',
      prompt:
        'On launch morning you find three problems: node-3 is NotReady; sprout-api’s 2.1 rollout is stuck, with its new Pods in `ImagePullBackOff` while the old ones still run; and the sprout-web Service has an empty Endpoints line. Rosa’s link uses node-1’s address, and the website’s Pods run on node-1 and node-2. Which problem stops the link from loading?',
      stepRef: 'follow',
      options: [
        {
          id: 'service',
          text: 'The sprout-web Service with no endpoints',
          correct: true,
          explanation:
            'Right. Follow the request: the NodePort leads to the sprout-web Service, which has no Pods to send it to, so the connection fails right there. The other two are real problems, but requests get past them.',
        },
        {
          id: 'rollout',
          text: 'The stuck 2.1 rollout',
          explanation:
            'A stuck rollout keeps the old Pods serving (lesson 9), so sprout-api still answers. It needs fixing, but it isn’t what stops the link.',
        },
        {
          id: 'node',
          text: 'node-3 being NotReady',
          explanation:
            'The link goes to node-1, and the website’s Pods run on node-1 and node-2, so a dead node-3 isn’t in the request’s way. Plug it back in, but follow the request first.',
        },
      ],
    },
    {
      id: 'fix-selector',
      kind: 'fix',
      mode: 'yaml',
      prompt:
        'The website loads but says it can’t reach the plant service. Following the request, you find that this sprout-api Service has an empty Endpoints line. sprout-api’s Pods are labelled `app=sprout-api` and listen on port 8080. Fix the Service.',
      stepRef: 'follow',
      setup: () =>
        running(113, {
          [API_FILE]: sproutApiDeployment(3, '2.0'),
          'sprout-web.yaml': sproutWebDeployment(2, '1.1', 'http://sprout-api'),
          'web-service.yaml': sproutWebNodePort(30080),
        }),
      file: 'api-service.yaml',
      initial: sproutApiService().replace(/selector:\n {4}app: sprout-api/, 'selector:\n    app: api'),
      seconds: 10,
      check: (state) => {
        const svc = getObject(state, 'Service', 'sprout-api');
        return svc !== undefined && serviceServesDeployment(state, svc, 'sprout-api');
      },
      reference: sproutApiService(),
      explanation:
        'The selector is how a Service finds its Pods. With `app: sprout-api`, the API Pods become endpoints on port 8080, and the website reaches sprout-api through the Service name again.',
    },
    {
      id: 'apply-again',
      kind: 'predict',
      prompt:
        'A release of `sprout-api:2.1`, a tag that was never pushed, got stuck. You ran `kubectl rollout undo`, and sprout-api runs 2.0 again. But `sprout-api.yaml` still says `sprout-api:2.1`. A teammate runs `kubectl apply -f sprout-api.yaml`. What happens?',
      stepRef: 'fix',
      setup: () => {
        const ok = running(114, { [API_FILE]: sproutApiDeployment(3, '2.0') });
        const release = runLines(ok, [`@write ${API_FILE}`, `kubectl apply -f ${API_FILE}`], {
          files: { [API_FILE]: sproutApiDeployment(3, '2.1') },
        });
        const undone = runLines(advanceBy(release.state, 30), ['kubectl rollout undo deployment/sprout-api']);
        return advanceBy(undone.state, 60);
      },
      run: [`kubectl apply -f ${API_FILE}`],
      seconds: 60,
      options: [
        {
          id: 'stuck',
          text: 'The 2.1 rollout starts again and gets stuck on a Pod that can’t pull its image',
          correct: true,
          explanation:
            'Right. Apply makes the Deployment match the file, and the file says 2.1. That’s why a quick fix in the cluster needs the file fixed too, straight away.',
        },
        {
          id: 'nothing',
          text: 'Nothing: the Deployment remembers it was rolled back and stays on 2.0',
          explanation:
            'The undo is in `kubectl rollout history`, but apply doesn’t look at it. Apply makes the Deployment match the file, so it changes what differs: the image.',
        },
        {
          id: 'refused',
          text: 'The API server refuses the file because the image doesn’t exist',
          explanation:
            'Kubernetes doesn’t check by default whether an image exists. The kubelet finds out when it tries to pull it.',
        },
      ],
      outcome: (state) => {
        const image =
          getObject(state, 'Deployment', 'sprout-api')?.spec.template.spec.containers[0]?.image ?? '';
        if (normaliseImageRef(image) !== normaliseImageRef(BAD)) return 'nothing';
        const stuck = listObjects(state, 'Pod').some(
          (p) => p.status.containerStatuses?.[0]?.state?.waiting?.reason === 'ImagePullBackOff',
        );
        return stuck ? 'stuck' : 'nothing';
      },
    },
  ],
};
