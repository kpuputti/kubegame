// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test } from 'vitest';
import { createState } from '../../sim/state';
import { SimSession } from '../sim/session';
import { Terminal } from './Terminal';

afterEach(cleanup);

function setup() {
  const session = new SimSession(createState());
  render(
    <>
      <Terminal session={session} autoFocus />
      <button type="button">after</button>
    </>,
  );
  return { session, input: screen.getByRole('textbox', { name: 'Terminal input' }), user: userEvent.setup() };
}

test('runs a typed command and shows its output', async () => {
  const { input, user } = setup();
  await user.type(input, 'kubectl get nodes{Enter}');
  expect(screen.getByRole('log').textContent).toMatch(/node-1\s+Ready/);
});

test('Tab completes a partly typed word', async () => {
  const { input, user } = setup();
  await user.type(input, 'kubectl get depl');
  await user.keyboard('{Tab}');
  expect(input).toHaveProperty('value', 'kubectl get deployments ');
  expect(input).toBe(document.activeElement);
});

// Regression: Tab always completed, so keyboard users could never leave the terminal.
test('Tab leaves the terminal on an empty line and after Escape', async () => {
  const { input, user } = setup();
  const after = screen.getByRole('button', { name: 'after' });
  await user.click(input);
  await user.keyboard('{Tab}');
  expect(after).toBe(document.activeElement);

  await user.click(input);
  await user.type(input, 'kubectl get po');
  await user.keyboard('{Escape}{Tab}');
  expect(after).toBe(document.activeElement);
  expect(input).toHaveProperty('value', 'kubectl get po');
});

test('up arrow recalls history', async () => {
  const { input, user } = setup();
  await user.type(input, 'kubectl get pods{Enter}');
  await user.keyboard('{ArrowUp}');
  expect(input).toHaveProperty('value', 'kubectl get pods');
});
