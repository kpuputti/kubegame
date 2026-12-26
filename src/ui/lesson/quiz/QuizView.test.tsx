// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { QuizDef } from '../../../lessons/types';
import { QuizView } from './QuizView';
import { newRun } from './run';

afterEach(cleanup);

const quiz: QuizDef = {
  questions: [
    {
      id: 'q',
      kind: 'choice',
      prompt: 'What does `kubectl get pods` show?',
      options: [
        { id: 'a', text: 'The `READY` column', correct: true, explanation: 'Yes, and `STATUS` too.' },
        { id: 'b', text: 'Nothing', explanation: 'It lists Pods.' },
      ],
    },
  ],
};

// Regression: prompts and options used to show the backticks literally.
test('renders code spans in the prompt, options and explanations', () => {
  const run = { ...newRun(quiz, 0), answers: { q: { choice: 'a', correct: true } } };
  const noop = () => undefined;
  render(
    <QuizView
      quiz={quiz}
      run={run}
      onChange={noop}
      stepTitles={{}}
      onReview={noop}
      onFinished={noop}
      onRetry={noop}
    />,
  );
  const heading = screen.getByRole('heading', { level: 2 });
  expect(heading.textContent).toBe('What does kubectl get pods show?');
  expect(heading.querySelector('code')?.textContent).toBe('kubectl get pods');
  expect(screen.getByText('READY', { selector: 'code' })).toBeTruthy();
  expect(screen.getByText('STATUS', { selector: 'code' })).toBeTruthy();
  expect(document.body.textContent).not.toContain('`');
});
