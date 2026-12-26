import { expect, it } from 'vitest';
import { createState } from '../sim/state';
import { useAManifest } from './goals';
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
