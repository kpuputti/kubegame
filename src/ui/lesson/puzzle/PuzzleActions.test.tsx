// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createState } from '../../../sim/state';
import { PuzzleActions } from './PuzzleActions';

afterEach(cleanup);

test('an action waits, disabled and explained, until it is available', () => {
  const onRun = vi.fn();
  const state = createState({ seed: 1 });
  const actions = [
    {
      label: 'Plug node-3 back in',
      line: '@node-up node-3',
      availableWhen: (s: typeof state) => s.tick >= 10,
      waitLabel: 'Wait for the replacement',
    },
  ];
  const { rerender } = render(<PuzzleActions actions={actions} state={state} onRun={onRun} />);
  const button = screen.getByRole('button', { name: 'Plug node-3 back in' });
  expect(button).toHaveProperty('disabled', true);
  expect(button.getAttribute('aria-describedby')).toBeTruthy();
  expect(screen.getByText('Wait for the replacement')).toBeTruthy();
  fireEvent.click(button);
  expect(onRun).not.toHaveBeenCalled();

  rerender(<PuzzleActions actions={actions} state={{ ...state, tick: 10 }} onRun={onRun} />);
  expect(button).toHaveProperty('disabled', false);
  expect(screen.queryByText('Wait for the replacement')).toBeNull();
  fireEvent.click(button);
  expect(onRun).toHaveBeenCalledWith('@node-up node-3');
});
