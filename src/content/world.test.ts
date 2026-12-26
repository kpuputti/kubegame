import { expect, it } from 'vitest';
import { buildTranscript } from '../lessons/transcript';
import { REGISTRY } from './images';
import { REMINDERS_IMAGE, dockerMachine } from './world';

const out = (lines: string[], workspace?: string) =>
  buildTranscript(lines, { state: dockerMachine(1, workspace, { pulled: ['node:24-alpine'] }) }).map((e) =>
    e.kind === 'command' ? `$ ${e.command}\n${e.output}` : '',
  );

it('sprout-api builds, runs on port 8080 and answers like the Kubernetes image', () => {
  const [, run, , logs, curl] = out(
    [
      'docker build -t sprout-api:1.0 .',
      'docker run -d --name api -p 8080:8080 sprout-api:1.0',
      '@wait 2',
      'docker logs api',
      'curl localhost:8080',
    ],
    'sprout-api',
  );
  expect(run).toMatch(/^\$ docker run .*\n[0-9a-f]{64}$/);
  expect(logs).toContain('sprout-api 1.0 starting\nloaded 3 watering schedules\nlistening on port 8080');
  expect(curl).toContain('{"status":"ok","plants":3}');
});

it('the reminders job runs from the team registry and exits', () => {
  const [run, ps] = out([`docker run ${REMINDERS_IMAGE}`, 'docker ps -a']);
  expect(run).toContain('fern: water today\nbasil: water today\ncactus: fine for 9 more days');
  expect(run).toContain(`Unable to find image '${REMINDERS_IMAGE}' locally`);
  expect(ps).toMatch(/Exited \(0\)/);
});

it('pushes to the team registry', () => {
  const lines = out(
    [
      'docker build -t sprout-api:1.0 .',
      `docker tag sprout-api:1.0 ${REGISTRY}/sprout-api:1.0`,
      `docker push ${REGISTRY}/sprout-api:1.0`,
    ],
    'sprout-api',
  );
  expect(lines[2]).toContain(`The push refers to repository [${REGISTRY}/sprout-api]`);
});
