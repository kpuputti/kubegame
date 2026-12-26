// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { PredictQuestion } from '../../../lessons/types';
import { createState } from '../../../sim/state';
import { PredictView } from './PredictView';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const question: PredictQuestion = {
  id: 'q',
  kind: 'predict',
  prompt: 'How many pods?',
  setup: () => createState({ seed: 1 }),
  run: ['kubectl create deployment web --image=nginx:1.27 --replicas=2'],
  seconds: 20,
  options: [
    { id: '2', text: 'Two', correct: true, explanation: 'yes' },
    { id: '0', text: 'None', explanation: 'no' },
  ],
  outcome: () => '2',
};

/** Like QuizView: records the answer in parent state, which re-renders PredictView. */
function Host({ q = question }: { q?: PredictQuestion }) {
  const [answered, setAnswered] = useState<string | undefined>();
  return (
    <PredictView question={q} order={['2', '0']} answered={answered} onAnswer={(id) => setAnswered(id)} />
  );
}

// Regression: recording the answer re-ran an effect whose cleanup cleared the play-out timer,
// so the question stayed on "Playing it out…" for ever.
test('plays the scenario out to the end after the answer is recorded', () => {
  render(<Host />);
  act(() => screen.getByRole('radio', { name: /Two/ }).click());
  act(() => screen.getByRole('button', { name: 'Lock in and play it out' }).click());
  expect(screen.getByRole('status').textContent).toMatch(/Playing it out/);
  act(() => vi.advanceTimersByTime(5000));
  expect(screen.getByRole('status').textContent).toMatch(/The simulation ended with: Two/);
});

test('a long scenario plays out in a few seconds, not one frame per sim second', () => {
  render(<Host q={{ ...question, seconds: 300 }} />);
  expect(screen.getByText(/and 5 minutes pass/)).toBeTruthy();
  act(() => screen.getByRole('radio', { name: /Two/ }).click());
  act(() => screen.getByRole('button', { name: 'Lock in and play it out' }).click());
  act(() => vi.advanceTimersByTime(6500));
  expect(screen.getByRole('status').textContent).toMatch(/The simulation ended with: Two/);
});
