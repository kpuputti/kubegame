// Learner progress, stored in localStorage and exported as JSON.
// Versioned: every stored or imported document is migrated to the current
// version before use. Add a migration when the shape changes.

export const PROGRESS_VERSION = 1;

export type LessonPhase = 'story' | 'explain' | 'puzzle' | 'quiz';

export interface LessonProgress {
  /** Furthest phase the learner has reached. */
  reached: LessonPhase;
  puzzleSolved: boolean;
  /** Best quiz score as a fraction (0–1). */
  quizBest?: number;
  /** ISO time the lesson was completed (quiz passed). */
  completedAt?: string;
}

export interface Progress {
  version: typeof PROGRESS_VERSION;
  lessons: Record<string, LessonProgress>;
}

export const emptyProgress = (): Progress => ({ version: PROGRESS_VERSION, lessons: {} });

type Migration = (doc: Record<string, unknown>) => Record<string, unknown>;

/**
 * migrations[n] turns a version-n document into version n+1. Empty while
 * there is only one version; tests inject migrations to prove the chain.
 */
export const MIGRATIONS: Record<number, Migration> = {};

export class ProgressError extends Error {}

const PHASES: readonly LessonPhase[] = ['story', 'explain', 'puzzle', 'quiz'];

export function phaseIndex(phase: LessonPhase): number {
  return PHASES.indexOf(phase);
}

/** Parse, migrate and validate an untrusted progress document. */
export function parseProgress(raw: unknown, migrations: Record<number, Migration> = MIGRATIONS): Progress {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new ProgressError('This file is not a kubegame progress file.');
  }
  return validate(migrateDoc(raw as Record<string, unknown>, migrations, PROGRESS_VERSION));
}

/** Bring a document up to `target` by running migrations in order. */
export function migrateDoc(
  raw: Record<string, unknown>,
  migrations: Record<number, Migration>,
  target: number,
): Record<string, unknown> {
  let doc = raw;
  let version = doc.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new ProgressError('This file is not a kubegame progress file (no version).');
  }
  if (version > target) {
    throw new ProgressError('This progress file comes from a newer version of kubegame.');
  }
  while (version < target) {
    const migrate = migrations[version];
    if (!migrate) throw new ProgressError(`No migration from progress version ${version}.`);
    version++;
    doc = { ...migrate(doc), version };
  }
  return doc;
}

function validate(doc: Record<string, unknown>): Progress {
  const lessons = doc.lessons;
  if (typeof lessons !== 'object' || lessons === null || Array.isArray(lessons)) {
    throw new ProgressError('Progress file has no lessons.');
  }
  const out: Record<string, LessonProgress> = {};
  for (const [id, value] of Object.entries(lessons as Record<string, unknown>)) {
    if (typeof value !== 'object' || value === null) continue;
    const v = value as Record<string, unknown>;
    const reached = PHASES.includes(v.reached as LessonPhase) ? (v.reached as LessonPhase) : 'story';
    const entry: LessonProgress = { reached, puzzleSolved: v.puzzleSolved === true };
    if (typeof v.quizBest === 'number' && v.quizBest >= 0 && v.quizBest <= 1) entry.quizBest = v.quizBest;
    if (typeof v.completedAt === 'string' && !Number.isNaN(Date.parse(v.completedAt))) {
      entry.completedAt = v.completedAt;
    }
    out[id] = entry;
  }
  return { version: PROGRESS_VERSION, lessons: out };
}
