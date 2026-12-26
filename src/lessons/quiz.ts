// Quiz engine: order (shuffled on retry), scoring and the pass gate.
// Randomness is injected so tests are deterministic.

import type { ChoiceOption, Question, QuizDef } from './types';

export const DEFAULT_PASS_RATIO = 0.8;

export type Random = () => number;

export function shuffle<T>(items: readonly T[], random: Random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** A question as shown in one attempt: options in display order. */
export type QuizItem = Question & { order: string[] };

/** Build one attempt. The first attempt keeps the authored order; retries shuffle questions and options. */
export function buildAttempt(quiz: QuizDef, attempt: number, random: Random): QuizItem[] {
  const questions = attempt === 0 ? quiz.questions : shuffle(quiz.questions, random);
  return questions.map((q) => {
    const ids = 'options' in q ? q.options.map((o) => o.id) : [];
    return { ...q, order: attempt === 0 ? ids : shuffle(ids, random) };
  });
}

export function correctOption(options: readonly ChoiceOption[]): ChoiceOption {
  const correct = options.filter((o) => o.correct);
  if (correct.length !== 1) throw new Error(`expected exactly one correct option, found ${correct.length}`);
  return correct[0]!;
}

/**
 * Questions needed to pass: "about 80%", rounded to the nearest question
 * (2 of 3, 3 of 4, 4 of 5). Rounding up would demand a perfect score on short quizzes.
 */
export function requiredCorrect(quiz: QuizDef): number {
  return Math.max(1, Math.round((quiz.passRatio ?? DEFAULT_PASS_RATIO) * quiz.questions.length));
}

export function passed(quiz: QuizDef, correctCount: number): boolean {
  return correctCount >= requiredCorrect(quiz);
}
