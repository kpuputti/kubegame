// The drill depends on timing: the replacement must appear a while after the
// puzzle opens, and the plug-in button stays disabled until then, because
// plugging node-3 in earlier would leave its Pod in place for good.

import { runLines } from '../../../lessons/scenario';
import { DOWN_NODE, puzzle } from './puzzle';

const goal = (id: string) => puzzle.goals.find((g) => g.id === id)!;
const plugIn = puzzle.actions![0]!;

describe('lesson 5 puzzle', () => {
  it('opens over a minute before the replacement, and the replacement comes within two', () => {
    expect(goal('moved').check(runLines(puzzle.setup(), []))).toBe(false);
    expect(goal('moved').check(runLines(puzzle.setup(), ['@wait 60']))).toBe(false);
    expect(goal('moved').check(runLines(puzzle.setup(), ['@wait 120']))).toBe(true);
  });

  it('keeps the plug-in button disabled until the replacement is running', () => {
    expect(plugIn.availableWhen!(puzzle.setup())).toBe(false);
    expect(plugIn.availableWhen!(runLines(puzzle.setup(), ['@wait 60']).state)).toBe(false);
    expect(plugIn.availableWhen!(runLines(puzzle.setup(), ['@wait 120']).state)).toBe(true);
    const early = runLines(puzzle.setup(), [plugIn.line], { actions: puzzle.actions! });
    expect(early.failures).toHaveLength(1);
  });

  it('accepts describe node/node-3 and describe nodes node-3', () => {
    for (const cmd of [`kubectl describe node/${DOWN_NODE}`, `kubectl describe nodes ${DOWN_NODE}`]) {
      expect(goal('conditions').check(runLines(puzzle.setup(), [cmd]))).toBe(true);
    }
    expect(goal('conditions').check(runLines(puzzle.setup(), ['kubectl describe node node-1']))).toBe(false);
  });

  it("counts the replacement's events (get events or describe pod), not an original Pod's", () => {
    const original = runLines(puzzle.setup(), [
      '@wait 120',
      'kubectl get events --field-selector involvedObject.name=sprout-api-869c5749bf-qjfn9',
    ]);
    expect(goal('trail').check(original)).toBe(false);
    for (const cmd of [
      'kubectl get events --field-selector involvedObject.name=sprout-api-869c5749bf-l75nq',
      'kubectl describe pod sprout-api-869c5749bf-l75nq',
    ]) {
      expect(goal('trail').check(runLines(puzzle.setup(), ['@wait 120', cmd]))).toBe(true);
    }
  });
});
