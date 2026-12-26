import { expect, it } from 'vitest';
import { createState } from '../sim/state';
import { dockerMachine, WEB_IMAGE } from '../content/world';
import { sproutwiseImages } from '../content/images';
import {
  sproutApiDeployment,
  sproutApiService,
  sproutWebDeployment,
  sproutWebNodePort,
} from '../content/manifests';
import { getObject } from '../sim/store';
import {
  container,
  deploymentServes,
  envOf,
  nodeReady,
  serviceServesDeployment,
  publishes,
  publishesToNetwork,
  running,
  selectedExactly,
  useAManifest,
} from './goals';
import { runLines } from './scenario';

const POD = `apiVersion: v1
kind: Pod
metadata:
  name: hello
spec:
  containers:
    - name: hello
      image: nginx:1.27
`;

const broken = (lines: string[]) => {
  const { state, history } = runLines(createState({ seed: 1 }), lines, { files: { 'hello.yaml': POD } });
  return useAManifest.broken({ state, history });
};

it('useAManifest allows apply, reads, deletes and failed commands', () => {
  expect(
    broken([
      '@write hello.yaml',
      'kubectl apply -f hello.yaml',
      'kubectl get pods',
      'kubectl run hello --image=nginx:1.27', // AlreadyExists: nothing changed
      'kubectl delete pod hello',
      'kubectl apply -f hello.yaml',
    ]),
  ).toBeUndefined();
});

it('useAManifest flags a successful imperative change', () => {
  expect(broken(['kubectl run web --image=nginx:1.27'])).toMatch(/changed the cluster without a manifest/);
});

it('Docker helpers read a container: running, published ports, env', () => {
  const { state } = runLines(dockerMachine(1, undefined, { apps: true }), [
    `docker run -d --name web -p 8000:3000 -e API_URL=http://a -e API_URL=http://b ${WEB_IMAGE}`,
  ]);
  const web = container(state, 'web');
  expect(running(web)).toBe(true);
  expect(publishes(web, 8000, 3000)).toBe(true);
  expect(publishes(web, 3000, 3000)).toBe(false);
  expect(envOf(web, 'API_URL')).toBe('http://b');
  expect(envOf(web, 'MISSING')).toBeUndefined();
  expect(publishesToNetwork(web, 8000, 3000)).toBe(true);
});

it('publishesToNetwork rejects a port bound to 127.0.0.1 only', () => {
  const { state } = runLines(dockerMachine(1, undefined, { apps: true }), [
    `docker run -d --name web -p 127.0.0.1:8000:3000 -e API_URL=http://a ${WEB_IMAGE}`,
  ]);
  const web = container(state, 'web');
  expect(publishes(web, 8000, 3000)).toBe(true);
  expect(publishesToNetwork(web, 8000, 3000)).toBe(false);
});

it('publishesToNetwork rejects a UDP-only port', () => {
  const { state } = runLines(dockerMachine(1, undefined, { apps: true }), [
    `docker run -d --name web -p 8000:3000/udp -e API_URL=http://a ${WEB_IMAGE}`,
  ]);
  expect(publishesToNetwork(container(state, 'web'), 8000, 3000)).toBe(false);
});

it('nodeReady follows the node going quiet and coming back', () => {
  const { state } = runLines(createState({ seed: 1 }), ['@node-down node-2', '@wait 60']);
  expect(nodeReady(state, 'node-1')).toBe(true);
  expect(nodeReady(state, 'node-2')).toBe(false);
  expect(nodeReady(runLines(state, ['@node-up node-2', '@wait 10']).state, 'node-2')).toBe(true);
  expect(nodeReady(state, 'node-9')).toBe(false);
});

it('selectedExactly judges each get pods -l / --selector by what it listed at the time', () => {
  const ctxFor = (lines: string[]) => runLines(createState({ seed: 1 }), lines);
  const setup = [
    'kubectl run a --image=nginx:1.27 --labels=app=web',
    'kubectl run b --image=nginx:1.27 --labels=app=web,tier=frontend',
    'kubectl run c --image=nginx:1.27',
  ];
  expect(selectedExactly(ctxFor([...setup, 'kubectl get pods -l app=web']), ['a', 'b'])).toBe(true);
  expect(selectedExactly(ctxFor([...setup, 'kubectl get pods --selector=tier']), ['b'])).toBe(true);
  expect(selectedExactly(ctxFor([...setup, "kubectl get po -l 'app notin (web)'"]), ['c'])).toBe(true);
  // Flags before the resource type, and -o wide, are fine.
  expect(selectedExactly(ctxFor([...setup, 'kubectl get -l app=web pods -o wide']), ['a', 'b'])).toBe(true);
  // Too many Pods, no selector, or another kind don't count.
  expect(selectedExactly(ctxFor([...setup, 'kubectl get pods -l app!=x']), ['a', 'b'])).toBe(false);
  expect(selectedExactly(ctxFor([...setup, 'kubectl get pods']), ['a', 'b'])).toBe(false);
  expect(selectedExactly(ctxFor([...setup, 'kubectl get nodes -l app=web']), [])).toBe(false);
  // A selector run before c got the label listed only a and b: it never counts for a, b and c.
  const later = ctxFor([...setup, 'kubectl get pods -l app=web', 'kubectl label pod c app=web']);
  expect(selectedExactly(later, ['a', 'b', 'c'])).toBe(false);
  // -o name and --no-headers listings count too.
  expect(selectedExactly(ctxFor([...setup, 'kubectl get pods -l app=web -o name']), ['a', 'b'])).toBe(true);
  expect(selectedExactly(ctxFor([...setup, 'kubectl get pods -lapp=web --no-headers']), ['a', 'b'])).toBe(
    true,
  );
  // A selector that only matched c while it was mislabelled stops counting once the labels change.
  const relabelled = ctxFor([
    ...setup,
    "kubectl get pods -l 'app notin (web)'",
    'kubectl label pod c app=web',
  ]);
  expect(selectedExactly(relabelled, ['c'])).toBe(false);
});

const sproutCluster = (apiUrl: string, extra: Record<string, string> = {}) =>
  runLines(
    createState({ seed: 3, images: sproutwiseImages() }),
    [
      ...['api.yaml', 'web.yaml', ...Object.keys(extra)].map((f) => `@write ${f}`),
      ...['api.yaml', 'web.yaml', ...Object.keys(extra)].map((f) => `kubectl apply -f ${f}`),
      '@wait 30',
    ],
    {
      files: {
        'api.yaml': sproutApiDeployment(2, '2.0'),
        'web.yaml': sproutWebDeployment(2, '1.1', apiUrl),
        ...extra,
      },
    },
  ).state;

it('deploymentServes needs every Pod to answer 200, including its upstream call', () => {
  const svcs = { 'api-svc.yaml': sproutApiService() };
  const good = sproutCluster('http://sprout-api', svcs);
  expect(deploymentServes(good, 'sprout-web', 3000)).toBe(true);
  expect(deploymentServes(good, 'sprout-api', 8080)).toBe(true);
  expect(deploymentServes(good, 'sprout-api', 80)).toBe(false);
  expect(deploymentServes(good, 'nope', 80)).toBe(false);
  // No Service for the API: the website answers 502.
  expect(deploymentServes(sproutCluster('http://sprout-api'), 'sprout-web', 3000)).toBe(false);
});

it('serviceServesDeployment checks every endpoint and leaves the RNG alone', () => {
  const state = sproutCluster('http://sprout-api', {
    'api-svc.yaml': sproutApiService(),
    'web-svc.yaml': sproutWebNodePort(30080),
  });
  const rng = [...state.rng];
  const web = getObject(state, 'Service', 'sprout-web')!;
  expect(serviceServesDeployment(state, web, 'sprout-web')).toBe(true);
  expect(serviceServesDeployment(state, web, 'sprout-api')).toBe(false);
  expect(state.rng).toEqual(rng);
  const wrongPort = sproutCluster('http://sprout-api', {
    'web-svc.yaml': sproutWebNodePort().replace('targetPort: 3000', 'targetPort: 80'),
  });
  expect(
    serviceServesDeployment(wrongPort, getObject(wrongPort, 'Service', 'sprout-web')!, 'sprout-web'),
  ).toBe(false);
});
