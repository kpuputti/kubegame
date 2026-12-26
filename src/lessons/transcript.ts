// A recorded terminal session for explainer text: commands run against a
// fresh sim, with the sim's own output. Lessons never hand-write output, so
// what they show is whatever the golden-tested simulator prints.

import { runCommand } from '../cli/run';
import { createState } from '../sim/state';
import type { SimState } from '../sim/types';
import { advanceBy } from './scenario';

export type TranscriptEntry =
  { kind: 'command'; command: string; output: string; exitCode: number } | { kind: 'wait'; seconds: number };

export interface TranscriptOptions {
  seed?: number;
  /** Worker node count (default 3). */
  nodes?: number;
  /** Files in the working directory, for `kubectl apply -f`. */
  files?: Record<string, string>;
}

const WAIT = /^@wait\s+(\d+)$/;

/** Lines are commands, or `@wait <seconds>` to let sim time pass. */
export function buildTranscript(
  lines: readonly string[],
  options: TranscriptOptions = {},
): TranscriptEntry[] {
  const { seed = 1, nodes = 3, files = {} } = options;
  let state: SimState = createState({
    seed,
    files,
    nodes: Array.from({ length: nodes }, (_, i) => ({ name: `node-${i + 1}` })),
  });
  const entries: TranscriptEntry[] = [];
  for (const line of lines) {
    const wait = WAIT.exec(line.trim());
    if (wait) {
      const seconds = Number(wait[1]);
      state = advanceBy(state, seconds);
      entries.push({ kind: 'wait', seconds });
      continue;
    }
    const r = runCommand(line, { state });
    state = r.state;
    entries.push({
      kind: 'command',
      command: line,
      output: r.output.map((o) => o.text).join('\n'),
      exitCode: r.exitCode,
    });
  }
  return entries;
}

/** "30 seconds", "1 minute", "4 minutes 20 seconds". */
export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  const parts = [
    ...(m ? [`${m} minute${m === 1 ? '' : 's'}`] : []),
    ...(s || !m ? [`${s} second${s === 1 ? '' : 's'}`] : []),
  ];
  return parts.join(' ');
}

/** "30 seconds later", "4 minutes 20 seconds later". */
export function waitLabel(seconds: number): string {
  return `${formatDuration(seconds)} later`;
}
