import { expect, it } from 'vitest';
import { createState } from '../sim/state';
import { getObject } from '../sim/store';
import { dockerMachine } from '../content/world';
import { applyFix, runLines } from './scenario';

const POD = `apiVersion: v1
kind: Pod
metadata:
  name: hello
spec:
  containers:
    - name: hello
      image: nginx:1.27
`;

it('runs commands, writes solution files and lets time pass', () => {
  const run = runLines(
    createState({ seed: 1 }),
    ['@write hello.yaml', 'kubectl apply -f hello.yaml', '@wait 30', 'kubectl logs hello'],
    { files: { 'hello.yaml': POD } },
  );
  expect(run.failures).toEqual([]);
  expect(getObject(run.state, 'Pod', 'hello')?.status.phase).toBe('Running');
  expect(run.history.map((h) => h.command)).toEqual(['kubectl apply -f hello.yaml', 'kubectl logs hello']);
});

it('reports a missing solution file and failing commands', () => {
  const run = runLines(createState({ seed: 1 }), ['@write nope.yaml', 'kubectl get pod nope']);
  expect(run.failures).toHaveLength(2);
});

it('applyFix keeps each output chunk on its own line', () => {
  const { output } = applyFix(
    {
      id: 'x',
      kind: 'fix',
      mode: 'command',
      prompt: '',
      setup: () => dockerMachine(1),
      initial: '',
      seconds: 1,
      check: () => false,
      reference: '',
      explanation: '',
    },
    'docker run sprout-reminders',
  );
  expect(output).toMatch(/locally\ndocker: Error response from daemon/);
});
