// Running lines of commands against a sim state, outside the UI: puzzle
// reference solutions, quiz scenarios and explainer setups use this.

import { runCommand } from '../cli/run';
import type { CommandContext } from '../cli/types';
import { tick } from '../sim/tick';
import type { SimState } from '../sim/types';
import type { CommandRecord } from '../ui/sim/session';
import { applyNodeFault, parseDirective } from './directives';
import type { FixQuestion, PredictQuestion, PuzzleAction } from './types';

export function withFile(state: SimState, path: string, content: string): SimState {
  return { ...state, files: { ...state.files, [path]: content } };
}

export interface Run {
  state: SimState;
  history: CommandRecord[];
  /** Lines that failed, with their output. */
  failures: string[];
}

/**
 * Run terminal lines against a state. `@write <path>` puts a solution file in place, `@wait <seconds>` lets time pass,
 * `@node-down <node>` / `@node-up <node>` cut and restore a node's power.
 */
export function runLines(
  start: SimState,
  lines: readonly string[],
  options: {
    enabled?: CommandContext['enabled'];
    files?: Record<string, string>;
    /** A puzzle's buttons: a line that presses one fails while the button is disabled. */
    actions?: readonly PuzzleAction[];
  } = {},
): Run {
  let state = start;
  const history: CommandRecord[] = [];
  const failures: string[] = [];
  for (const line of lines) {
    const d = parseDirective(line);
    if (d?.kind === 'wait') {
      state = advanceBy(state, d.seconds);
      continue;
    }
    if (d?.kind === 'write') {
      const content = options.files?.[d.path];
      if (content === undefined) failures.push(`${line}: no such solution file`);
      else state = withFile(state, d.path, content);
      continue;
    }
    if (d?.kind === 'node-down' || d?.kind === 'node-up') {
      const button = options.actions?.find((a) => a.line.trim() === line.trim());
      if (button?.availableWhen && !button.availableWhen(state)) {
        failures.push(`${line}: the "${button.label}" button is still disabled here`);
        continue;
      }
      state = applyNodeFault(state, d);
      continue;
    }
    if (d) {
      failures.push(`${line}: not supported here`);
      continue;
    }
    const r = runCommand(line, { state, ...(options.enabled ? { enabled: options.enabled } : {}) });
    history.push({
      command: line,
      exitCode: r.exitCode,
      calls: r.apiCalls,
      tick: state.tick,
      output: r.output.map((o) => o.text).join('\n'),
    });
    if (r.exitCode !== 0)
      failures.push(`${line} → exit ${r.exitCode}: ${r.output.map((o) => o.text).join('\n')}`);
    state = r.state;
  }
  return { state, history, failures };
}

export function advanceBy(state: SimState, seconds: number): SimState {
  let s = state;
  for (let i = 0; i < seconds; i++) s = tick(s).state;
  return s;
}

/** The commands a predict question runs, given its start state. */
export function predictCommands(q: PredictQuestion, start: SimState): string[] {
  return typeof q.run === 'function' ? q.run(start) : q.run;
}

/** Apply a fix-the-YAML/command answer in the sim and check the result. */
export function applyFix(q: FixQuestion, answer: string): { ok: boolean; output: string } {
  let state = q.setup();
  const line = q.mode === 'yaml' ? `kubectl apply -f ${q.file ?? 'fix.yaml'}` : answer.trim();
  if (q.mode === 'yaml') state = withFile(state, q.file ?? 'fix.yaml', answer);
  const r = runCommand(line, { state });
  const output = r.output.map((o) => o.text).join('\n');
  return { ok: q.check(advanceBy(r.state, q.seconds)), output };
}
