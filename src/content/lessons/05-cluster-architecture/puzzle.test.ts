// The drill depends on timing: the replacement must appear after the puzzle
// opens, and plugging node-3 back in too early leaves its Pod in place.

import { runLines } from '../../../lessons/scenario';
import { DOWN_NODE, puzzle } from './puzzle';

const goal = (id: string) => puzzle.goals.find((g) => g.id === id)!;

describe('lesson 5 puzzle', () => {
  it('opens before the replacement, and the replacement comes within a minute', () => {
    const start = runLines(puzzle.setup(), []);
    expect(goal('moved').check(start)).toBe(false);
    const later = runLines(puzzle.setup(), ['@wait 15']);
    expect(goal('moved').check(later)).toBe(false);
    expect(goal('moved').check(runLines(puzzle.setup(), ['@wait 60']))).toBe(true);
  });

  it('plugging node-3 in before the replacement leaves its Pod there', () => {
    const run = runLines(puzzle.setup(), [
      `kubectl describe node ${DOWN_NODE}`,
      `@node-up ${DOWN_NODE}`,
      '@wait 120',
    ]);
    expect(goal('conditions').check(run)).toBe(true);
    expect(goal('back').check(run)).toBe(true);
    expect(goal('moved').check(run)).toBe(false);
  });

  it('accepts describe node/node-3 and describe nodes node-3', () => {
    for (const cmd of [`kubectl describe node/${DOWN_NODE}`, `kubectl describe nodes ${DOWN_NODE}`]) {
      expect(goal('conditions').check(runLines(puzzle.setup(), [cmd]))).toBe(true);
    }
    expect(goal('conditions').check(runLines(puzzle.setup(), ['kubectl describe node node-1']))).toBe(false);
  });
});
