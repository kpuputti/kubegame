// The progress store: one in-memory copy, persisted to localStorage on
// every change. React reads it with useSyncExternalStore (useProgress.ts).

import {
  emptyProgress,
  parseProgress,
  ProgressError,
  phaseIndex,
  type LessonPhase,
  type LessonProgress,
  type Progress,
} from './schema';

export const STORAGE_KEY = 'kubegame.progress';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export class ProgressStore {
  private progress: Progress;
  private readonly listeners = new Set<() => void>();
  /** Set when stored progress could not be read (shown once on the course map). */
  readonly loadError: string | undefined;

  constructor(private readonly storage: KeyValueStorage | undefined) {
    const { progress, error } = load(storage);
    this.progress = progress;
    this.loadError = error;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): Progress => this.progress;

  lesson(id: string): LessonProgress | undefined {
    return this.progress.lessons[id];
  }

  isComplete(id: string): boolean {
    return this.progress.lessons[id]?.completedAt !== undefined;
  }

  /** Record that the learner reached a phase (never moves backwards). */
  reach(id: string, phase: LessonPhase): void {
    const cur = this.entry(id);
    if (phaseIndex(phase) <= phaseIndex(cur.reached)) return;
    this.set(id, { ...cur, reached: phase });
  }

  solvePuzzle(id: string): void {
    const cur = this.entry(id);
    if (cur.puzzleSolved) return;
    this.set(id, { ...cur, puzzleSolved: true, reached: phaseIndex(cur.reached) < 3 ? 'quiz' : cur.reached });
  }

  recordQuiz(id: string, score: number, passedNow: boolean, now: Date): void {
    const cur = this.entry(id);
    const next: LessonProgress = { ...cur, quizBest: Math.max(cur.quizBest ?? 0, score) };
    if (passedNow && !cur.completedAt) next.completedAt = now.toISOString();
    this.set(id, next);
  }

  export(): string {
    return `${JSON.stringify(this.progress, null, 2)}\n`;
  }

  /** Replace progress with an imported file. Throws ProgressError on a bad file. */
  import(text: string): void {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new ProgressError('This file is not valid JSON.');
    }
    this.replace(parseProgress(raw));
  }

  reset(): void {
    this.replace(emptyProgress());
  }

  private entry(id: string): LessonProgress {
    return this.progress.lessons[id] ?? { reached: 'story', puzzleSolved: false };
  }

  private set(id: string, value: LessonProgress): void {
    this.replace({ ...this.progress, lessons: { ...this.progress.lessons, [id]: value } });
  }

  private replace(progress: Progress): void {
    this.progress = progress;
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {
      // Storage full or blocked (private mode): progress still works for this visit.
    }
    for (const l of this.listeners) l();
  }
}

function load(storage: KeyValueStorage | undefined): { progress: Progress; error?: string } {
  let text: string | null;
  try {
    text = storage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return {
      progress: emptyProgress(),
      error: 'Your browser blocked saved progress, so it will not be kept.',
    };
  }
  if (!text) return { progress: emptyProgress() };
  try {
    return { progress: parseProgress(JSON.parse(text)) };
  } catch (e) {
    try {
      // Keep the unreadable copy so it isn't lost on the next save.
      storage?.setItem(`${STORAGE_KEY}.unreadable`, text);
    } catch {
      // Nothing more we can do.
    }
    return {
      progress: emptyProgress(),
      error: `Saved progress could not be read (${e instanceof Error ? e.message : 'unknown error'}). Starting fresh.`,
    };
  }
}
