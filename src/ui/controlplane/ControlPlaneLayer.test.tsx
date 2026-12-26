// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ControlPlaneLayer, stepMs } from './ControlPlaneLayer';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const flow = {
  id: 1,
  command: 'kubectl apply -f web.yaml',
  calls: [{ verb: 'create' as const, kind: 'Deployment', name: 'web' }],
};

test('the layer starts paused on step 1 and moves only when asked (lesson 5 review: it raced ahead)', () => {
  vi.useFakeTimers();
  render(<ControlPlaneLayer flow={flow} />);
  expect(screen.getByText(/^Step 1 of/)).toBeTruthy();
  act(() => void vi.advanceTimersByTime(30_000));
  expect(screen.getByText(/^Step 1 of/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Next step →' }));
  expect(screen.getByText(/^Step 2 of/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Play steps' }));
  act(() => void vi.advanceTimersByTime(3_900));
  expect(screen.getByText(/^Step 2 of/)).toBeTruthy();
});

test('playing gives each caption time to be read', () => {
  expect(stepMs('short')).toBe(4000);
  expect(stepMs(Array.from({ length: 30 }, () => 'word').join(' '))).toBe(9000);
});
