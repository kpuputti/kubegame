import { expect, it } from 'vitest';
import { createState } from '../sim/state';
import { dockerMachine, WEB_IMAGE } from '../content/world';
import {
  container,
  envOf,
  nodeReady,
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
