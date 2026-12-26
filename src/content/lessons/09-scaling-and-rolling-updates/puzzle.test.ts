import { expect, it } from 'vitest';
import { evaluatePuzzle } from '../../../lessons/puzzle';
import { runLines } from '../../../lessons/scenario';
import { puzzle } from './puzzle';

const status = (lines: string[]) => evaluatePuzzle(puzzle, runLines(puzzle.setup(), lines));

it('scaling, set image and undo keep the rule; deleting the Deployment or its Pods breaks it', () => {
  const ok = status([
    'kubectl rollout undo deployment/sprout-api',
    'kubectl scale deployment sprout-api --replicas=5',
    'kubectl get pods',
  ]);
  expect(ok.rules.every((r) => !r.broken)).toBe(true);
  expect(status(['kubectl delete pod sprout-api-5bff54fb95-2mbkj']).rules[0]?.broken).toMatch(/by hand/);
  expect(status(['kubectl delete deployment sprout-api']).rules[0]?.broken).toMatch(/by hand/);
});

it('shipping 2.0 straight over the stuck release reaches the end state, but the undo goal stays open', () => {
  const s = status([
    'kubectl scale deployment sprout-api --replicas=5',
    'kubectl set image deployment/sprout-api sprout-api=registry.sproutwise.example/sprout-api:2.0',
    'kubectl rollout status deployment/sprout-api',
    '@wait 5',
  ]);
  const done = Object.fromEntries(s.goals.map((g) => [g.id, g.done]));
  expect(done).toEqual({ undo: false, scale: true, ship: true, status: true });
});

it('undo after shipping 2.0 goes back to the broken release', () => {
  const s = status([
    'kubectl scale deployment sprout-api --replicas=5',
    'kubectl set image deployment/sprout-api sprout-api=registry.sproutwise.example/sprout-api:2.0',
    'kubectl rollout status deployment/sprout-api',
    'kubectl rollout undo deployment/sprout-api',
    '@wait 30',
  ]);
  expect(s.goals.find((g) => g.id === 'ship')?.done).toBe(false);
});
