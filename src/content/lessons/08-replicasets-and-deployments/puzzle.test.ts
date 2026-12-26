import { expect, it } from 'vitest';
import { evaluatePuzzle } from '../../../lessons/puzzle';
import { runLines } from '../../../lessons/scenario';
import { puzzle, showsOwner } from './puzzle';

const done = (lines: string[], files: Record<string, string> = {}) => {
  const run = runLines(puzzle.setup(), lines, { files });
  return Object.fromEntries(evaluatePuzzle(puzzle, run).goals.map((g) => [g.id, g.done]));
};

it('the owner goal accepts describe pod(s) and get pod -o yaml on a sprout-api Pod', () => {
  expect(done(['kubectl describe pod sprout-api-869c5749bf-7wcn8']).owner).toBe(true);
  expect(done(['kubectl describe pods']).owner).toBe(true);
  expect(done(['kubectl get pod sprout-api-869c5749bf-7wcn8 -o yaml']).owner).toBe(true);
  expect(done(['kubectl describe pod web-1']).owner).toBe(false);
  expect(done(['kubectl get pods']).owner).toBe(false);
});

it('showsOwner accepts selectors, -o=yaml, pod/NAME and whole-list yaml', () => {
  expect(showsOwner('kubectl describe pods -l app=sprout-api')).toBe(true);
  expect(showsOwner('kubectl describe pod/sprout-api-869c5749bf-7wcn8')).toBe(true);
  expect(showsOwner('kubectl get pods -o yaml')).toBe(true);
  expect(showsOwner('kubectl get pod sprout-api-869c5749bf-7wcn8 -o=yaml')).toBe(true);
  expect(showsOwner('kubectl get pod sprout-api-869c5749bf-7wcn8 --output=json')).toBe(true);
  expect(showsOwner('kubectl get pod sprout-api-869c5749bf-7wcn8 -o wide')).toBe(false);
  expect(showsOwner('kubectl describe rs sprout-api-869c5749bf')).toBe(false);
  expect(showsOwner('kubectl describe pod web-1 sprout-api-869c5749bf-7wcn8')).toBe(false);
});

it('changing the label instead of keeping app=sprout-web does not meet the Deployment goal', () => {
  const draft = puzzle.solutionFiles?.['sprout-web.yaml'] ?? '';
  const selectorFix = draft
    .replace('app: sprout-web\n  template', 'app: web\n  template')
    .replace(/labels:\n {8}app: sprout-web/, 'labels:\n        app: web');
  expect(selectorFix).toContain('matchLabels:\n      app: web');
  const goals = done(
    [
      'kubectl describe pod sprout-api-869c5749bf-7wcn8',
      '@write sprout-web.yaml',
      'kubectl apply -f sprout-web.yaml',
      '@wait 20',
      'kubectl delete pod web-1 api-2',
      'kubectl get pods',
    ],
    { 'sprout-web.yaml': selectorFix },
  );
  expect(goals.deployment).toBe(false);
  // The hand-made Pods are still judged by image, so that goal is met either way.
  expect(goals['no-hand-made']).toBe(true);
});
