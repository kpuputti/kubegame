// A recorded terminal session for explainer text: commands run against a
// fresh sim, with the sim's own output. Lessons never hand-write output, so
// what they show is whatever the golden-tested simulator prints.

import { runCommand } from '../cli/run';
import { sproutwiseImages } from '../content/images';
import { dockerMachine } from '../content/world';
import { createState } from '../sim/state';
import type { SimState } from '../sim/types';
import { applyNodeFault, faultLabel, parseDirective } from './directives';
import { advanceBy } from './scenario';

export type TranscriptEntry =
  | { kind: 'command'; command: string; output: string; exitCode: number }
  | { kind: 'wait'; seconds: number }
  | { kind: 'edit'; file: string; from: string; to: string }
  | { kind: 'fault'; label: string };

export interface TranscriptOptions {
  seed?: number;
  /** Worker node count (default 3). */
  nodes?: number;
  /** Files in the working directory, for `kubectl apply -f`. */
  files?: Record<string, string>;
  /** Start from this state instead (seed, nodes and files are then ignored). */
  state?: SimState;
}

export interface DockerSpec {
  pulled?: string[];
  apps?: boolean;
}

/** What a lesson's <Transcript> / <DockerView> asks for, as plain data. */
export interface StartSpec {
  seed?: number;
  nodes?: number;
  files?: Record<string, string>;
  /** A Docker machine with the course's images (true); `pulled` images already on it, `apps` puts sprout-api/sprout-web on the registry. */
  docker?: boolean | DockerSpec;
  /** Course workspace whose files are in the working directory (implies docker). */
  workspace?: string;
}

/** The start state for a transcript or view: a cluster (with Sproutwise's images on the team registry), or a Docker machine from the course world. */
export function startState(spec: StartSpec): SimState {
  const { seed = 1, nodes = 3, files = {}, docker, workspace } = spec;
  if (docker || workspace) {
    const opts = typeof docker === 'object' ? docker : {};
    const state = dockerMachine(seed, workspace, {
      ...(opts.pulled ? { pulled: opts.pulled } : {}),
      ...(opts.apps ? { apps: true } : {}),
    });
    return { ...state, files: { ...state.files, ...files } };
  }
  return createState({
    seed,
    files,
    images: sproutwiseImages(),
    nodes: Array.from({ length: nodes }, (_, i) => ({ name: `node-${i + 1}` })),
  });
}

/**
 * Lines are commands, `@wait <seconds>` to let sim time pass,
 * `@edit <file> <old> -> <new>` to change text in a working-directory file,
 * or `@node-down <node>` / `@node-up <node>` to cut and restore a node's power.
 */
export function buildTranscript(
  lines: readonly string[],
  options: TranscriptOptions = {},
): TranscriptEntry[] {
  return play(lines, options.state ?? startState(options)).entries;
}

/** Run transcript lines and return the final state (for views that show where a session ends up). */
export function playLines(lines: readonly string[], state: SimState): SimState {
  return play(lines, state).state;
}

function play(lines: readonly string[], start: SimState): { entries: TranscriptEntry[]; state: SimState } {
  let state = start;
  const entries: TranscriptEntry[] = [];
  for (const line of lines) {
    const d = parseDirective(line);
    if (d?.kind === 'wait') {
      state = advanceBy(state, d.seconds);
      entries.push({ kind: 'wait', seconds: d.seconds });
      continue;
    }
    if (d?.kind === 'edit') {
      const content = state.files[d.file];
      if (content === undefined || !content.includes(d.from))
        throw new Error(`@edit: ${d.file} has no "${d.from}" to replace`);
      state = { ...state, files: { ...state.files, [d.file]: content.replace(d.from, d.to) } };
      entries.push({ kind: 'edit', file: d.file, from: d.from, to: d.to });
      continue;
    }
    if (d?.kind === 'node-down' || d?.kind === 'node-up') {
      state = applyNodeFault(state, d);
      entries.push({ kind: 'fault', label: faultLabel(d) });
      continue;
    }
    if (d) throw new Error(`${line}: not supported in transcripts`);
    const r = runCommand(line, { state });
    state = r.state;
    entries.push({
      kind: 'command',
      command: line,
      output: r.output.map((o) => o.text).join('\n'),
      exitCode: r.exitCode,
    });
  }
  return { entries, state };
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

/** "edit hello.yaml: nginx:1.27 → nginx:1.28". */
export function editLabel(e: { file: string; from: string; to: string }): string {
  return `edit ${e.file}: ${e.from} → ${e.to}`;
}

/** "30 seconds later", "4 minutes 20 seconds later". */
export function waitLabel(seconds: number): string {
  return `${formatDuration(seconds)} later`;
}
