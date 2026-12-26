import { expect, it } from 'vitest';
import { createState } from '../../../sim/state';
import { realFixture } from '../../golden/fixtures';
import { runKubectl } from '../index';

// The golden tests collapse whitespace, so column widths need their own check.
const conditionsBlock = (text: string) => {
  const lines = text.split('\n');
  const i = lines.findIndex((l) => l.startsWith('  Type   ') && l.includes('LastHeartbeatTime'));
  return lines.slice(i, i + 3);
};

it('describe node pads the Conditions columns exactly like kubectl', () => {
  const real = conditionsBlock(realFixture('k8s/describe-node'));
  const r = runKubectl(createState({ seed: 'node-describe' }), ['describe', 'node', 'node-1']);
  const sim = conditionsBlock(r.output.map((o) => o.text).join('\n'));
  for (const word of ['Status', 'LastHeartbeatTime', 'LastTransitionTime', 'Reason', 'Message']) {
    expect(sim[0]!.indexOf(word), word).toBe(real[0]!.indexOf(word));
  }
  // The first data row (MemoryPressure False …) lines up the same way.
  expect(sim[2]!.indexOf('False')).toBe(real[2]!.indexOf('False'));
  expect(sim[2]!.indexOf('KubeletHasSufficientMemory')).toBe(real[2]!.indexOf('KubeletHasSufficientMemory'));
});
