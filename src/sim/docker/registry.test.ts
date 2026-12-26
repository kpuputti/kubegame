import { expect, it } from 'vitest';
import { appFiles } from '../../cli/golden/fixtures';
import { runCommand } from '../../cli/run';
import type { SimState } from '../types';
import { createState } from '../state';
import { enableDocker } from './setup';
import { HUB_PUSH_DENIED } from './registry';

const TEAM = 'registry.team.example';

const start = (teamRegistries?: string[]) =>
  enableDocker(
    createState({ seed: 'reg', files: appFiles('hello') }),
    teamRegistries ? { teamRegistries } : {},
  );

function sh(state: SimState, lines: string[]) {
  const out: { output: string; exitCode: number }[] = [];
  for (const line of lines) {
    const r = runCommand(line, { state });
    state = r.state;
    out.push({ output: r.output.map((o) => o.text).join('\n'), exitCode: r.exitCode });
  }
  return { state, history: out };
}

it('a team registry accepts pushes without a registry container, and serves them back', () => {
  const run = sh(start([TEAM]), [
    'docker build -t hello:1.0 .',
    `docker tag hello:1.0 ${TEAM}/hello:1.0`,
    `docker push ${TEAM}/hello:1.0`,
    `docker pull ${TEAM}/nope:1.0`,
  ]);
  const push = run.history[2]!;
  expect(push.exitCode).toBe(0);
  expect(push.output).toContain(`The push refers to repository [${TEAM}/hello]`);
  expect(push.output).toMatch(/1\.0: digest: sha256:[0-9a-f]{64} size: 856/);
  expect(run.state.docker!.registry[`${TEAM}/hello:1.0`]).toBeDefined();
  const pull = run.history[3]!;
  expect(pull.exitCode).toBe(1);
  expect(pull.output).toContain(`${TEAM}/nope:1.0: not found`);
});

it('other registries still deny pushes', () => {
  const run = sh(start(), [
    'docker build -t hello:1.0 .',
    `docker tag hello:1.0 ${TEAM}/hello:1.0`,
    `docker push ${TEAM}/hello:1.0`,
  ]);
  expect(run.history[2]!.output).toContain(HUB_PUSH_DENIED);
});
