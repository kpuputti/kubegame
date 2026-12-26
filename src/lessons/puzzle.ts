// Puzzle evaluation: goal predicates on the final cluster state plus
// optional rules about how the learner got there. Any valid path wins.

import type { PuzzleContext, PuzzleDef } from './types';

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
