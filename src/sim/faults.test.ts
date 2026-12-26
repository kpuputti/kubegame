import { expect, it } from 'vitest';
import { killNode, restoreNode } from './faults';
import { createState } from './state';
import { listObjects } from './store';
import { tick } from './tick';
import type { SimState } from './types';

it('a node that comes back records the kubelet restart events, then NodeReady (as on kind)', () => {
  let s: SimState = createState({ seed: 'faults' });
  for (let i = 0; i < 40; i++) s = tick(s).state;
  s = structuredClone(s);
  killNode(s, 'node-2');
  for (let i = 0; i < 70; i++) s = tick(s).state;
  s = structuredClone(s);
  const restoredAt = s.time;
  restoreNode(s, 'node-2');
  s = tick(s).state;
  const reasons = listObjects(s, 'Event', 'all')
    .filter((e) => e.involvedObject.name === 'node-2' && e.firstTimestamp >= restoredAt)
    .sort((a, b) => a.firstTimestamp - b.firstTimestamp)
    .map((e) => `${e.source.component}:${e.reason}`);
  expect(reasons).toEqual([
    'kubelet:Starting',
    'kubelet:NodeAllocatableEnforced',
    'kubelet:NodeHasSufficientMemory',
    'kubelet:NodeHasNoDiskPressure',
    'kubelet:NodeHasSufficientPID',
    'kube-proxy:Starting',
    'kubelet:NodeReady',
  ]);
});
