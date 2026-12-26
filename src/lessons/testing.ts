// Shared helpers implementing "Lesson definition of done" step 2 for any
// lesson: run the reference solution, compute predict answers, apply fixes,
// and check that every command shown in the lesson runs in the sim.

import { runCommand } from '../cli/run';
import { tick } from '../sim/tick';
import type { SimState } from '../sim/types';
import { evaluatePuzzle } from './puzzle';
import { advanceBy, runLines, type Run } from './scenario';
export { applyFix } from './scenario';
import { predictCommands } from './scenario';
import type { PredictQuestion, PuzzleDef } from './types';

export interface SolutionResult extends Run {
  solved: boolean;
  /** Sim seconds after the last command until the goals were met. */
  secondsToSolve?: number;
}

/** Run the reference solution and let the cluster settle, checking the goals every second (like the UI). */
export function runSolution(puzzle: PuzzleDef): SolutionResult {
  const run = runLines(puzzle.setup(), puzzle.solution, {
    ...(puzzle.enabled ? { enabled: puzzle.enabled } : {}),
    ...(puzzle.solutionFiles ? { files: puzzle.solutionFiles } : {}),
    ...(puzzle.actions ? { actions: puzzle.actions } : {}),
  });
  let state = run.state;
  const limit = puzzle.settleSeconds ?? 120;
  for (let s = 0; s <= limit; s++) {
    if (evaluatePuzzle(puzzle, { state, history: run.history }).solved) {
      return { ...run, state, solved: true, secondsToSolve: s };
    }
    state = tick(state).state;
  }
  return { ...run, state, solved: false };
}

/** The start state must not already satisfy the puzzle. */
export function startIsSolved(puzzle: PuzzleDef): boolean {
  return evaluatePuzzle(puzzle, { state: puzzle.setup(), history: [] }).solved;
}

/** Run a predict-the-outcome scenario and return the option the sim proves right. */
export function predictOutcome(q: PredictQuestion): { option: string; failures: string[] } {
  const start = q.setup();
  const run = runLines(start, predictCommands(q, start));
  return { option: q.outcome(advanceBy(run.state, q.seconds)), failures: run.failures };
}

// ---------------------------------------------------------------- commands in lesson text

const COMMAND_START = /^(kubectl|docker)\s/;

/** Commands shown in lesson prose: <Command>…</Command>, ```sh blocks, and inline `kubectl …`/`docker …` code. */
export function extractCommands(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/<Command>([\s\S]*?)<\/Command>/g)) found.push(m[1]!.trim());
  for (const m of text.matchAll(/```(?:sh|shell|bash|console)\n([\s\S]*?)```/g)) {
    for (const raw of m[1]!.split('\n')) {
      const line = raw.replace(/^\$\s+/, '').trim();
      if (COMMAND_START.test(line)) found.push(line);
    }
  }
  // Command lists in component props: <Transcript lines={[...]} />, <ClusterView commands={[...]} />.
  for (const list of text.matchAll(/\b(?:lines|commands)=\{\[([\s\S]*?)\]\}/g)) {
    for (const m of list[1]!.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)) {
      const code = (m[1] ?? m[2]!).replace(/\\(.)/g, '$1').trim();
      if (COMMAND_START.test(code)) found.push(code);
    }
  }
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    const code = m[1]!.trim();
    if (COMMAND_START.test(code)) found.push(code);
  }
  return [...new Set(found)];
}

/**
 * A command "runs in the sim" when the simulator understands it: not a
 * "not supported"/"command not found" answer. Errors such as NotFound for a
 * placeholder name are fine.
 */
export function commandProblem(line: string, state: SimState): string | undefined {
  const r = runCommand(line, { state });
  const text = r.output.map((o) => o.text).join('');
  if (r.exitCode === 127) return `${line}: command not found`;
  if (/not supported in this simulator/.test(text)) return `${line}: ${text.trim()}`;
  if (/^error: unknown (flag|command|shorthand flag)/m.test(text)) return `${line}: ${text.trim()}`;
  return undefined;
}
