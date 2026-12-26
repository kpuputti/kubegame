import { expect, it } from 'vitest';
import { evaluatePuzzle } from '../../../lessons/puzzle';
import { runLines } from '../../../lessons/scenario';
import { getObject } from '../../../sim/store';
import { puzzle, THEOS_API_FILE, TIDIED_SERVICES } from './puzzle';

const SERVICES = puzzle.solutionFiles!['services.yaml']!;
const API = puzzle.solutionFiles!['sprout-api.yaml']!;
const EDITOR = { 'services.yaml': TIDIED_SERVICES, 'sprout-api.yaml': THEOS_API_FILE };

const goalsOf = (run: Parameters<typeof evaluatePuzzle>[1]) =>
  Object.fromEntries(evaluatePuzzle(puzzle, run).goals.map((g) => [g.id, g.done]));

const play = (lines: string[], files: Record<string, string> = {}) =>
  runLines(puzzle.setup(), lines, { files: { ...EDITOR, ...files } });

it('at the start all three problems show, and nothing is solved', () => {
  const run = play([
    'kubectl get nodes',
    'kubectl get deployments',
    'kubectl describe service sprout-web',
    'curl http://172.18.0.2:30080',
  ]);
  const [nodes, deployments, svc, curl] = run.history;
  expect(nodes!.output).toMatch(/node-3\s+NotReady/);
  expect(deployments!.output).toMatch(/sprout-api\s+3\/5/);
  expect(svc!.output).toMatch(/Selector:\s+app=web/);
  expect(svc!.output).toMatch(/Endpoints:\s*\n/);
  expect(curl!.exitCode).toBe(7);
  expect(Object.values(goalsOf(run)).every((done) => !done)).toBe(true);
});

it('the editor files are what Theo applied this morning', () => {
  const svc = getObject(puzzle.setup(), 'Service', 'sprout-web')!;
  expect(svc.spec.selector).toEqual({ app: 'web' });
  expect(svc.spec.ports[0]!.nodePort).toBe(30080);
  expect(THEOS_API_FILE).toContain('sprout-api:2.1');
});

it('rollout undo fixes the cluster, but the file goal waits until the file says 2.0', () => {
  const undone = play(
    [
      '@node-up node-3',
      '@write services.yaml',
      'kubectl apply -f services.yaml',
      'kubectl rollout undo deployment/sprout-api',
      'kubectl rollout status deployment/sprout-api',
      'curl http://172.18.0.4:30080',
    ],
    { 'services.yaml': SERVICES },
  );
  expect(goalsOf(undone)).toEqual({ node: true, api: true, link: true, file: false, curl: true });

  const fixed = runLines(undone.state, ['@write sprout-api.yaml'], { files: { 'sprout-api.yaml': API } });
  expect(
    evaluatePuzzle(puzzle, { state: fixed.state, history: [...undone.history, ...fixed.history] }).solved,
  ).toBe(true);
});

it('with node-3 still down, the other fixes leave sprout-api short of 5 ready Pods', () => {
  const run = play(
    [
      '@write services.yaml',
      'kubectl apply -f services.yaml',
      '@write sprout-api.yaml',
      'kubectl apply -f sprout-api.yaml',
      '@wait 60',
      'curl http://172.18.0.2:30080',
    ],
    { 'services.yaml': SERVICES, 'sprout-api.yaml': API },
  );
  expect(goalsOf(run)).toEqual({ node: false, api: false, link: true, file: true, curl: true });
});

// Regression (review): a powered-off node still served its NodePort, and that ticked the curl goal.
it("node-3's address doesn't answer while node-3 has no power", () => {
  const run = play(
    ['@write services.yaml', 'kubectl apply -f services.yaml', '@wait 10', 'curl http://172.18.0.4:30080'],
    { 'services.yaml': SERVICES },
  );
  expect(run.history.at(-1)!.exitCode).toBe(7);
  expect(run.history.at(-1)!.output).toContain('Could not connect to server');
  expect(goalsOf(run).curl).toBe(false);
});

it('a new NodePort on another port does not count: Rosa’s link uses 30080', () => {
  const run = play([
    '@node-up node-3',
    'kubectl rollout undo deployment/sprout-api',
    '@wait 60',
    'kubectl expose deployment sprout-web --name=web-demo --type=NodePort --port=80 --target-port=3000',
  ]);
  const port = getObject(run.state, 'Service', 'web-demo')!.spec.ports[0]!.nodePort;
  const curl = runLines(run.state, [`curl http://172.18.0.2:${port}`]);
  expect(curl.history[0]!.output).toContain('Fern: water today');
  const goals = goalsOf({ state: curl.state, history: [...run.history, ...curl.history] });
  expect(goals.link).toBe(false);
  expect(goals.curl).toBe(false);
});

it('deleting the website Pods does not help: the Service still selects nothing', () => {
  const run = play(['kubectl delete pods -l app=sprout-web', '@wait 30', 'curl http://172.18.0.2:30080']);
  expect(run.history.at(-1)!.exitCode).toBe(7);
  expect(goalsOf(run).link).toBe(false);
});
