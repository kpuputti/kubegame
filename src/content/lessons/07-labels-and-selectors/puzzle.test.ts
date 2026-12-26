import { expect, it } from 'vitest';
import { runLines } from '../../../lessons/scenario';
import { puzzle } from './puzzle';

const WEB_1 = `apiVersion: v1
kind: Pod
metadata:
  name: web-1
  labels:
    app: sprout-web
spec:
  containers:
    - name: web-1
      image: registry.sproutwise.example/sprout-web:1.0
`;

const broken = (lines: string[]) => {
  const run = runLines(puzzle.setup(), lines, { files: { 'web-1.yaml': WEB_1 } });
  return puzzle.rules?.map((r) => r.broken(run)).find(Boolean);
};

it('relabelling with kubectl label or a re-applied manifest keeps the rule', () => {
  expect(broken(['kubectl label pod web-1 app=sprout-web'])).toBeUndefined();
  expect(broken(['@write web-1.yaml', 'kubectl apply -f web-1.yaml'])).toBeUndefined();
  expect(broken(['kubectl run extra --image=nginx:1.27 --dry-run=client'])).toBeUndefined();
});

it('deleting or creating a Pod breaks the rule', () => {
  expect(broken(['kubectl delete pod web-old'])).toMatch(/created or deleted a Pod/);
  expect(broken(['kubectl run extra --image=nginx:1.27'])).toMatch(/created or deleted a Pod/);
});

it('changing an image breaks the rule', () => {
  const swapped = WEB_1.replace('sprout-web:1.0', 'sprout-api:1.1');
  const run = runLines(puzzle.setup(), ['@write web-1.yaml', 'kubectl apply -f web-1.yaml'], {
    files: { 'web-1.yaml': swapped },
  });
  expect(puzzle.rules?.map((r) => r.broken(run)).find(Boolean)).toMatch(/web-1 runs a different image/);
});
