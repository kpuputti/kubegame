// State of one quiz attempt, kept by the lesson shell so it survives a
// detour to an explainer step and back.

import { buildAttempt, type QuizItem } from '../../../lessons/quiz';
import type { QuizDef } from '../../../lessons/types';

export interface QuizAnswer {
  correct: boolean;
  /** Chosen option id (choice and predict questions). */
  choice?: string;
  /** Submitted text (fix questions). */
  text?: string;
}

export interface QuizRun {
  attempt: number;
  items: QuizItem[];
  index: number;
  answers: Record<string, QuizAnswer>;
  finished: boolean;
}

export function newRun(quiz: QuizDef, attempt: number, random: () => number = Math.random): QuizRun {
  return { attempt, items: buildAttempt(quiz, attempt, random), index: 0, answers: {}, finished: false };
}

export function score(run: QuizRun): number {
  return run.items.filter((q) => run.answers[q.id]?.correct).length;
}
