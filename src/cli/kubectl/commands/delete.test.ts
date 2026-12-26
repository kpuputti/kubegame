import { expect, it } from 'vitest';
import { sproutwiseImages } from '../../../content/images';
import { createState } from '../../../sim/state';
import { listObjects } from '../../../sim/store';
import { tick } from '../../../sim/tick';
import type { SimState } from '../../../sim/types';
import { runKubectl } from '../index';

const IMAGE = 'registry.sproutwise.example/sprout-api:1.1';

it('a Deployment replaces a deleted Pod as soon as the delete starts, not after kubectl stops waiting', () => {
  let s: SimState = createState({ seed: 'delete-test', images: sproutwiseImages() });
  s = runKubectl(s, ['create', 'deployment', 'api', `--image=${IMAGE}`, '--replicas=2']).state;
  for (let i = 0; i < 20; i++) s = tick(s).state;
  const before = new Set(listObjects(s, 'Pod').map((p) => p.metadata.name));
  const victim = [...before][0]!;
  const startedAt = s.time;

  // sprout-api ignores SIGTERM, so kubectl waits the full 30 s grace period.
  const r = runKubectl(s, ['delete', 'pod', victim]);
  expect(r.exitCode).toBe(0);
  expect(r.state.time - startedAt).toBeGreaterThanOrEqual(30);

  const replacement = listObjects(r.state, 'Pod').find((p) => !before.has(p.metadata.name));
  expect(replacement?.metadata.creationTimestamp).toBe(startedAt);
});
