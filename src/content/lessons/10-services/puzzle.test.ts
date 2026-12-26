import { expect, it } from 'vitest';
import { evaluatePuzzle } from '../../../lessons/puzzle';
import { advanceBy, runLines } from '../../../lessons/scenario';
import { sproutwiseImages } from '../../images';
import { sproutApiDeployment, sproutWebDeployment } from '../../manifests';
import { createState } from '../../../sim/state';
import { getObject, listObjects } from '../../../sim/store';
import { puzzle, STALE_URL } from './puzzle';

const STALE_IP = /\/\/([\d.]+):/.exec(STALE_URL)![1]!;
const WEB = puzzle.solutionFiles!['sprout-web.yaml']!;

const done = (lines: string[], files: Record<string, string> = {}) => {
  const run = runLines(puzzle.setup(), lines, { files });
  return { run, goals: Object.fromEntries(evaluatePuzzle(puzzle, run).goals.map((g) => [g.id, g.done])) };
};

it("Theo's API_URL is the address of a sprout-api Pod from before the 2.0 rollout, and no Pod has it now", () => {
  const before = advanceBy(
    runLines(
      createState({
        seed: 10,
        images: sproutwiseImages(),
        files: { 'sprout-api.yaml': sproutApiDeployment(5, '1.1') },
      }),
      ['kubectl apply -f sprout-api.yaml'],
    ).state,
    30,
  );
  expect(listObjects(before, 'Pod').some((p) => p.status.podIP === STALE_IP)).toBe(true);
  const start = puzzle.setup();
  expect(listObjects(start, 'Pod').some((p) => p.status.podIP === STALE_IP)).toBe(false);
  expect(sproutWebDeployment(2, '1.1', STALE_URL)).toContain(STALE_IP);
});

it('at the start the website answers with its error page', () => {
  const start = puzzle.setup();
  const web = listObjects(start, 'Pod').find((p) => p.metadata.labels?.app === 'sprout-web')!;
  const r = runLines(start, [
    `kubectl logs ${web.metadata.name}`,
    `kubectl run test --image=busybox:1.37 --rm -i --restart=Never -- wget -qO- http://${web.status.podIP}:3000`,
  ]);
  expect(r.history[0]!.output).toContain(`using API at ${STALE_URL}`);
  expect(r.history[1]!.output).toContain('502 Bad Gateway');
});

it('kubectl expose for both Services and the edited file solve it too', () => {
  const first = done(
    [
      'kubectl expose deployment sprout-api --port=80 --target-port=8080',
      'kubectl expose deployment sprout-web --type=NodePort --port=80 --target-port=3000',
      '@write sprout-web.yaml',
      'kubectl apply -f sprout-web.yaml',
      '@wait 60',
    ],
    { 'sprout-web.yaml': WEB },
  );
  expect(first.goals).toEqual({ 'api-service': true, 'by-name': true, nodeport: true, curl: false });
  const port = getObject(first.run.state, 'Service', 'sprout-web')!.spec.ports[0]!.nodePort;
  // Any node works, also one without a sprout-web Pod.
  const curl = runLines(first.run.state, [`curl http://172.18.0.4:${port}`]);
  expect(
    evaluatePuzzle(puzzle, { state: curl.state, history: [...first.run.history, ...curl.history] }).solved,
  ).toBe(true);
});

it("the Service's ClusterIP in API_URL works but doesn't count as using its name", () => {
  const svc = done(['kubectl expose deployment sprout-api --port=80 --target-port=8080']);
  const ip = getObject(svc.run.state, 'Service', 'sprout-api')!.spec.clusterIP!;
  const r = runLines(
    svc.run.state,
    ['@write sprout-web.yaml', 'kubectl apply -f sprout-web.yaml', '@wait 60'],
    {
      files: { 'sprout-web.yaml': WEB.replace('http://sprout-api', `http://${ip}`) },
    },
  );
  const goals = Object.fromEntries(
    evaluatePuzzle(puzzle, { state: r.state, history: [...svc.run.history, ...r.history] }).goals.map((g) => [
      g.id,
      g.done,
    ]),
  );
  expect(goals['api-service']).toBe(true);
  expect(goals['by-name']).toBe(false);
});

// Regression (review): the website called its own Service, got its own page back and counted that as the API.
it('pointing API_URL at the website itself does not work and does not count', () => {
  const { run, goals } = done(
    [
      'kubectl expose deployment sprout-api --port=80 --target-port=8080',
      'kubectl expose deployment sprout-web --type=NodePort --port=80 --target-port=3000 --name=sprout-web',
      '@write sprout-web.yaml',
      'kubectl apply -f sprout-web.yaml',
      '@wait 60',
    ],
    { 'sprout-web.yaml': WEB.replace('http://sprout-api', 'http://sprout-web') },
  );
  expect(goals['by-name']).toBe(false);
  expect(goals.nodeport).toBe(false);
  const port = getObject(run.state, 'Service', 'sprout-web')!.spec.ports[0]!.nodePort;
  const curl = runLines(run.state, [`curl http://172.18.0.2:${port}`]);
  expect(curl.history[0]!.output).toContain("Can't reach the plant service at http://sprout-web");
});

it('a NodePort Service with the wrong targetPort does not count', () => {
  const { goals } = done(
    [
      'kubectl expose deployment sprout-api --port=80 --target-port=8080',
      'kubectl expose deployment sprout-web --type=NodePort --port=80',
      '@write sprout-web.yaml',
      'kubectl apply -f sprout-web.yaml',
      '@wait 60',
    ],
    { 'sprout-web.yaml': WEB },
  );
  expect(goals.nodeport).toBe(false);
});
