// Finds lessons in src/content/lessons/*/. Metadata loads eagerly (course
// map, cheat sheet); a lesson's content, puzzle and quiz load on demand.

import type { MDXContent } from 'mdx/types';
import type { Progress } from '../progress/schema';
import type { Lesson, LessonMeta, PuzzleDef, QuizDef } from './types';

const metaModules = import.meta.glob<{ meta: LessonMeta }>('../content/lessons/*/meta.ts', { eager: true });
const contentModules = import.meta.glob<{ default: MDXContent }>('../content/lessons/*/lesson.mdx');
const puzzleModules = import.meta.glob<{ puzzle: PuzzleDef }>('../content/lessons/*/puzzle.ts');
const quizModules = import.meta.glob<{ quiz: QuizDef }>('../content/lessons/*/quiz.ts');

/** "../content/lessons/06-pods/meta.ts" → "06-pods" */
export function folderOf(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 2]!;
}

function byFolder<T>(modules: Record<string, T>): Map<string, T> {
  return new Map(Object.entries(modules).map(([path, mod]) => [folderOf(path), mod]));
}

export const lessonMetas: readonly LessonMeta[] = Object.entries(metaModules)
  .map(([path, mod]) => {
    if (mod.meta.id !== folderOf(path)) {
      throw new Error(`Lesson folder ${folderOf(path)} has meta.id "${mod.meta.id}"; they must match.`);
    }
    return mod.meta;
  })
  .sort((a, b) => a.order - b.order);

const contents = byFolder(contentModules);
const puzzles = byFolder(puzzleModules);
const quizzes = byFolder(quizModules);

export function findMeta(id: string): LessonMeta | undefined {
  return lessonMetas.find((m) => m.id === id);
}

export async function loadLesson(id: string): Promise<Lesson | undefined> {
  const meta = findMeta(id);
  const content = contents.get(id);
  const puzzle = puzzles.get(id);
  const quiz = quizzes.get(id);
  if (!meta || !content || !puzzle || !quiz) return undefined;
  const [c, p, q] = await Promise.all([content(), puzzle(), quiz()]);
  return { meta, Content: c.default, puzzle: p.puzzle, quiz: q.quiz };
}

export type LessonStatus = 'locked' | 'available' | 'done';

export function lessonStatus(meta: LessonMeta, progress: Progress): LessonStatus {
  if (progress.lessons[meta.id]?.completedAt) return 'done';
  const ready = meta.prerequisites.every((p) => progress.lessons[p]?.completedAt);
  return ready ? 'available' : 'locked';
}

/** The lesson to continue with: the first available one, else the last. */
export function nextLesson(metas: readonly LessonMeta[], progress: Progress): LessonMeta | undefined {
  return metas.find((m) => lessonStatus(m, progress) === 'available') ?? metas[metas.length - 1];
}
