// "Lesson definition of done", step 2, for every lesson in this folder.
// New lessons are picked up automatically.

import type { MDXContent } from 'mdx/types';
import { describe, expect, it } from 'vitest';
import { correctOption } from '../../lessons/quiz';
import {
  applyFix,
  commandProblem,
  extractCommands,
  predictOutcome,
  runSolution,
  startIsSolved,
} from '../../lessons/testing';
import type { LessonMeta, PuzzleDef, QuizDef } from '../../lessons/types';
import { renderForReview } from '../../lessons/review';
import { validateLesson } from '../../lessons/validate';
import { lessonComponents } from '../../ui/lesson/mdx';
import { splitLesson } from '../../ui/lesson/split';

const metas = import.meta.glob<LessonMeta>('./*/meta.ts', { eager: true, import: 'meta' });
const puzzles = import.meta.glob<PuzzleDef>('./*/puzzle.ts', { eager: true, import: 'puzzle' });
const quizzes = import.meta.glob<QuizDef>('./*/quiz.ts', { eager: true, import: 'quiz' });
const contents = import.meta.glob<MDXContent>('./*/lesson.mdx', { eager: true, import: 'default' });

const folder = (path: string) => path.split('/')[1]!;
const byFolder = <T>(mods: Record<string, T>) =>
  new Map(Object.entries(mods).map(([p, m]) => [folder(p), m]));
const P = byFolder(puzzles);
const Q = byFolder(quizzes);
const C = byFolder(contents);
const S = byFolder(
  import.meta.glob<string>('./*/lesson.mdx', { eager: true, query: '?raw', import: 'default' }),
);
const allMetas = Object.values(metas);
const ids = [...byFolder(metas).keys()].sort();

it('finds the lessons', () => {
  expect(ids.length).toBeGreaterThan(0);
});

describe.each(ids)('lesson %s', (id) => {
  const meta = byFolder(metas).get(id)!;
  const puzzle = P.get(id);
  const quiz = Q.get(id);
  const Content = C.get(id);
  const source = S.get(id) ?? '';

  it('has every file, and its structure is valid', () => {
    expect(puzzle, 'puzzle.ts').toBeDefined();
    expect(quiz, 'quiz.ts').toBeDefined();
    expect(Content, 'lesson.mdx').toBeDefined();
    expect(
      validateLesson({ meta, puzzle: puzzle!, quiz: quiz!, Content: Content! }, source, allMetas),
    ).toEqual([]);
  });

  it('lesson.mdx is only a Story and Steps, matching the declared step ids', () => {
    const blocks = splitLesson(Content!, lessonComponents);
    expect(blocks.stray).toBe(0);
    expect(blocks.story).toBeDefined();
    expect(blocks.steps.every((s) => s.id && s.title)).toBe(true);
  });

  it('the start state does not already meet the goals', () => {
    expect(startIsSolved(puzzle!)).toBe(false);
  });

  it('the reference solution solves the puzzle', () => {
    const result = runSolution(puzzle!);
    expect(result.failures).toEqual([]);
    expect(result.solved).toBe(true);
  });

  it('every multiple choice question has exactly one correct option', () => {
    for (const q of quiz!.questions) {
      if (q.kind === 'choice' || q.kind === 'predict')
        expect(() => correctOption(q.options), q.id).not.toThrow();
    }
  });

  it('every predict-the-outcome answer is what the sim does', () => {
    for (const q of quiz!.questions) {
      if (q.kind !== 'predict') continue;
      const { option, failures } = predictOutcome(q);
      if (q.expectsError) expect(failures.length, `${q.id} should fail`).toBeGreaterThan(0);
      else expect(failures, q.id).toEqual([]);
      expect(option, q.id).toBe(correctOption(q.options).id);
    }
  });

  it('every fix question: the reference fix works and the starting text does not', () => {
    for (const q of quiz!.questions) {
      if (q.kind !== 'fix') continue;
      const good = applyFix(q, q.reference);
      expect(good.ok, `${q.id} reference\n${good.output}`).toBe(true);
      expect(applyFix(q, q.initial).ok, `${q.id} initial`).toBe(false);
    }
  });

  it('matches its rendered snapshot (what the learner sees; read by reviewers)', async () => {
    await expect(renderForReview(source, puzzle!, quiz!)).toMatchFileSnapshot(`./__rendered__/${id}.txt`);
  });

  it('every command shown in the lesson runs in the sim', () => {
    const texts = [source, puzzle!.brief, ...puzzle!.hints, ...(puzzle!.suggestions ?? [])];
    const commands = [...new Set(texts.flatMap(extractCommands).concat(puzzle!.suggestions ?? []))];
    const state = puzzle!.setup();
    const problems = commands.map((c) => commandProblem(c, state)).filter(Boolean);
    expect(problems).toEqual([]);
  });
});
