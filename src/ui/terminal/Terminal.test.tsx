// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test } from 'vitest';
import { createState } from '../../sim/state';
import { dockerMachine, API_IMAGE } from '../../content/world';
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

// Regression: at 1280px wide tables like `get nodes -o wide` wrapped and their columns fell apart.
test('table output does not wrap; other output does', async () => {
  const { input, user } = setup();
  await user.type(input, 'kubectl get nodes -o wide{Enter}');
  await user.type(input, 'kubectl describe node node-1{Enter}');
  await user.type(input, 'kubectl get pods nope{Enter}');
  const log = screen.getByRole('log');
  const table = [...log.querySelectorAll('span')].find((s) => s.textContent?.startsWith('NAME '))!;
  expect(table.className).toMatch(/table/);
  const describe = [...log.querySelectorAll('span')].find((s) => s.textContent?.startsWith('Name:'))!;
  expect(describe.className).not.toMatch(/table/);
  const error = [...log.querySelectorAll('span')].find((s) =>
    s.textContent?.startsWith('Error from server'),
  )!;
  expect(error.className).not.toMatch(/table/);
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

// Regression: lines typed while a slow command's output was still playing (docker stop: 10 s) were lost.
test('keeps lines typed while output is still playing and runs them afterwards', async () => {
  const session = new SimSession(dockerMachine(1, undefined, { apps: true, pulled: [API_IMAGE] }));
  render(<Terminal session={session} autoFocus />);
  const input = screen.getByRole('textbox', { name: 'Terminal input' });
  const user = userEvent.setup();
  await user.type(input, `docker run -d --name api ${API_IMAGE}{Enter}`);
  await user.type(input, 'docker stop api{Enter}');
  await user.type(input, 'docker rm api{Enter}');
  await user.type(input, 'docker ps -a{Enter}');
  await waitFor(
    () =>
      expect(session.commandHistory()).toEqual([
        `docker run -d --name api ${API_IMAGE}`,
        'docker stop api',
        'docker rm api',
        'docker ps -a',
      ]),
    { timeout: 5000 },
  );
  expect(session.state.docker!.containers).toEqual([]);
});
