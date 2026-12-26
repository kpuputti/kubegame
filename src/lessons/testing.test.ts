import { expect, it } from 'vitest';
import { createState } from '../sim/state';
import { commandProblem, extractCommands } from './testing';
import { stepIds } from './validate';

it('extracts commands from Command tags, sh blocks and inline code', () => {
  const text = [
    '<Command>kubectl get pods</Command>',
    '```sh',
    '$ kubectl get nodes',
    'docker ps',
    'echo not-a-k8s-command',
    '```',
    'Run `kubectl describe pod web` or `ls` to look.',
    '```yaml',
    'kubectl: not a command here',
    '```',
  ].join('\n');
  expect(extractCommands(text)).toEqual([
    'kubectl get pods',
    'kubectl get nodes',
    'docker ps',
    'kubectl describe pod web',
  ]);
});

it('extracts commands from Transcript and ClusterView props', () => {
  const text = [
    "<Transcript lines={['kubectl run hello --image=nginx:1.27', '@wait 30', 'kubectl get pods']} />",
    '<ClusterView',
    '  commands={["kubectl create deployment web --image=nginx:1.27"]}',
    '  caption="kubectl in a caption is not a command"',
    '/>',
  ].join('\n');
  expect(extractCommands(text)).toEqual([
    'kubectl run hello --image=nginx:1.27',
    'kubectl get pods',
    'kubectl create deployment web --image=nginx:1.27',
  ]);
});

it('flags commands the sim does not understand, but not ordinary errors', () => {
  const state = createState();
  expect(commandProblem('kubectl get pods', state)).toBeUndefined();
  expect(commandProblem('kubectl describe pod does-not-exist', state)).toBeUndefined();
  expect(commandProblem('kubectl get configmaps', state)).toMatch(/not supported/);
  expect(commandProblem('kubectl get pods -o jsonpath={.items}', state)).toMatch(/not supported/);
  expect(commandProblem('helm install x', state)).toMatch(/command not found/);
  expect(commandProblem('kubectl get pods --frobnicate', state)).toMatch(/unknown flag/);
});

it('reads step ids from lesson.mdx', () => {
  expect(stepIds('<Step id="a" title="A">x</Step>\n<Step title="B" id="b">')).toEqual(['a', 'b']);
});
