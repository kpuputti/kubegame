// Puzzle evaluation: goal predicates on the final cluster state plus
// optional rules about how the learner got there. Any valid path wins.

import type { PuzzleContext, PuzzleDef, PuzzleFile } from './types';

export interface GoalStatus {
  id: string;
  label: string;
  done: boolean;
}

export interface RuleStatus {
  id: string;
  label: string;
  /** Why the rule is broken, if it is. */
  broken?: string;
}

export interface PuzzleStatus {
  goals: GoalStatus[];
  rules: RuleStatus[];
  solved: boolean;
}

export function evaluatePuzzle(def: Pick<PuzzleDef, 'goals' | 'rules'>, ctx: PuzzleContext): PuzzleStatus {
  const goals = def.goals.map((g) => ({ id: g.id, label: g.label, done: safe(() => g.check(ctx), false) }));
  const rules = (def.rules ?? []).map((r) => {
    const broken = safe(() => r.broken(ctx), undefined);
    return broken ? { id: r.id, label: r.label, broken } : { id: r.id, label: r.label };
  });
  return { goals, rules, solved: goals.every((g) => g.done) && rules.every((r) => !r.broken) };
}

// A goal that throws (e.g. on an object it expected) counts as not met rather than crashing the page.
function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/** The puzzle's editor files, each with its kind resolved. */
export function editorFiles(def: Pick<PuzzleDef, 'editor'>): Required<PuzzleFile>[] {
  const list = def.editor === undefined ? [] : Array.isArray(def.editor) ? def.editor : [def.editor];
  return list.map((f) => ({ ...f, kind: f.kind ?? (/\.ya?ml$/.test(f.path) ? 'manifest' : 'file') }));
}
