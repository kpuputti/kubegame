import { describe, expect, it } from 'vitest';
import { createState } from '../sim/state';
import { evaluatePuzzle } from './puzzle';
import { buildAttempt, correctOption, passed, requiredCorrect, shuffle } from './quiz';
import type { ChoiceQuestion, QuizDef } from './types';

function seq(values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length]!;
}

const q = (id: string): ChoiceQuestion => ({
  id,
  kind: 'choice',
  prompt: id,
  options: [
    { id: 'a', text: 'A', correct: true, explanation: 'yes' },
    { id: 'b', text: 'B', explanation: 'no' },
    { id: 'c', text: 'C', explanation: 'no' },
  ],
});

describe('quiz engine', () => {
  const quiz: QuizDef = { questions: [q('1'), q('2'), q('3'), q('4'), q('5')] };

  it('needs 4 of 5 at the default 80%', () => {
    expect(requiredCorrect(quiz)).toBe(4);
    expect(passed(quiz, 3)).toBe(false);
    expect(passed(quiz, 4)).toBe(true);
    expect(requiredCorrect({ questions: [q('1'), q('2'), q('3')] })).toBe(2);
    expect(requiredCorrect({ questions: [q('1'), q('2'), q('3'), q('4')] })).toBe(3);
    expect(requiredCorrect({ questions: [q('1'), q('2'), q('3'), q('4')], passRatio: 1 })).toBe(4);
  });

  it('keeps the authored order first and shuffles on retry', () => {
    const first = buildAttempt(quiz, 0, seq([0]));
    expect(first.map((x) => x.id)).toEqual(['1', '2', '3', '4', '5']);
    expect(first[0]!.order).toEqual(['a', 'b', 'c']);
    const retry = buildAttempt(quiz, 1, seq([0.1, 0.7, 0.3, 0.9, 0.5]));
    expect(retry.map((x) => x.id).sort()).toEqual(['1', '2', '3', '4', '5']);
    expect(retry.map((x) => x.id)).not.toEqual(['1', '2', '3', '4', '5']);
    expect(retry.every((x) => [...x.order].sort().join() === 'a,b,c')).toBe(true);
  });

  it('shuffle is a permutation', () => {
    const items = [1, 2, 3, 4, 5, 6, 7];
    expect(shuffle(items, Math.random).sort()).toEqual(items);
  });

  it('finds the single correct option and rejects ambiguity', () => {
    expect(correctOption(q('x').options).id).toBe('a');
    expect(() =>
      correctOption([
        { id: 'a', text: '', explanation: '', correct: true },
        { id: 'b', text: '', explanation: '', correct: true },
      ]),
    ).toThrow();
  });
});

describe('puzzle evaluation', () => {
  const state = createState();
  it('is solved only when every goal is met and no rule is broken', () => {
    const def = {
      goals: [
        { id: 'g1', label: 'nodes exist', check: () => true },
        {
          id: 'g2',
          label: 'other',
          check: ({ history }: { history: readonly unknown[] }) => history.length > 0,
        },
      ],
      rules: [{ id: 'r1', label: 'no deletes', broken: () => undefined }],
    };
    expect(evaluatePuzzle(def, { state, history: [] }).solved).toBe(false);
    const ok = evaluatePuzzle(def, {
      state,
      history: [{ command: 'x', exitCode: 0, calls: [], tick: 0, output: '' }],
    });
    expect(ok.solved).toBe(true);
    const broken = evaluatePuzzle(
      { ...def, rules: [{ id: 'r1', label: 'no deletes', broken: () => 'you deleted a pod' }] },
      { state, history: [{ command: 'x', exitCode: 0, calls: [], tick: 0, output: '' }] },
    );
    expect(broken.solved).toBe(false);
    expect(broken.rules[0]!.broken).toBe('you deleted a pod');
  });

  it('treats a throwing goal as not met', () => {
    const status = evaluatePuzzle(
      {
        goals: [
          {
            id: 'g',
            label: 'g',
            check: () => {
              throw new Error('boom');
            },
          },
        ],
      },
      { state, history: [] },
    );
    expect(status.goals[0]!.done).toBe(false);
  });
});
