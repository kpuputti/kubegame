import { describe, expect, it } from 'vitest';
import { emptyProgress, migrateDoc, parseProgress, PROGRESS_VERSION, ProgressError } from './schema';
import { ProgressStore, STORAGE_KEY, type KeyValueStorage } from './store';

class MemoryStorage implements KeyValueStorage {
  data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
}

describe('parseProgress', () => {
  it('accepts the current version and drops invalid fields', () => {
    const p = parseProgress({
      version: PROGRESS_VERSION,
      lessons: {
        a: { reached: 'quiz', puzzleSolved: true, quizBest: 0.8, completedAt: '2026-01-02T03:04:05.000Z' },
        b: { reached: 'nonsense', quizBest: 7, completedAt: 'yesterday' },
        c: 'junk',
      },
    });
    expect(p.lessons.a).toEqual({
      reached: 'quiz',
      puzzleSolved: true,
      quizBest: 0.8,
      completedAt: '2026-01-02T03:04:05.000Z',
    });
    expect(p.lessons.b).toEqual({ reached: 'story', puzzleSolved: false });
    expect(p.lessons.c).toBeUndefined();
  });

  it('rejects files that are not progress, or from a newer version', () => {
    expect(() => parseProgress([])).toThrow(ProgressError);
    expect(() => parseProgress({ lessons: {} })).toThrow(/no version/);
    expect(() => parseProgress({ version: PROGRESS_VERSION + 1, lessons: {} })).toThrow(/newer version/);
  });

  it('runs the migration chain from older versions', () => {
    // A made-up history: v1 stored finished ids, v2 renamed the field, v3 is the object shape.
    const migrations = {
      1: (doc: Record<string, unknown>) => ({ finished: doc.done }),
      2: (doc: Record<string, unknown>) => ({
        lessons: Object.fromEntries((doc.finished as string[]).map((id) => [id, { reached: 'quiz' }])),
      }),
    };
    expect(migrateDoc({ version: 1, done: ['x'] }, migrations, 3)).toEqual({
      version: 3,
      lessons: { x: { reached: 'quiz' } },
    });
    expect(migrateDoc({ version: 3, lessons: {} }, migrations, 3)).toEqual({ version: 3, lessons: {} });
    expect(() => migrateDoc({ version: 1, done: [] }, { 1: migrations[1] }, 3)).toThrow(
      /No migration from progress version 2/,
    );
  });
});

describe('ProgressStore', () => {
  it('persists changes and reloads them', () => {
    const storage = new MemoryStorage();
    const store = new ProgressStore(storage);
    store.reach('l1', 'explain');
    store.reach('l1', 'story'); // never moves back
    store.solvePuzzle('l1');
    store.recordQuiz('l1', 0.6, false, new Date('2026-01-01T00:00:00Z'));
    store.recordQuiz('l1', 1, true, new Date('2026-01-02T00:00:00Z'));
    store.recordQuiz('l1', 0.4, false, new Date('2026-01-03T00:00:00Z'));
    const again = new ProgressStore(storage);
    expect(again.lesson('l1')).toEqual({
      reached: 'quiz',
      puzzleSolved: true,
      quizBest: 1,
      completedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(again.isComplete('l1')).toBe(true);
  });

  it('round-trips through export and import', () => {
    const a = new ProgressStore(new MemoryStorage());
    a.solvePuzzle('l1');
    a.recordQuiz('l1', 0.8, true, new Date('2026-01-02T00:00:00Z'));
    const b = new ProgressStore(new MemoryStorage());
    b.import(a.export());
    expect(b.getSnapshot()).toEqual(a.getSnapshot());
    expect(() => b.import('{not json')).toThrow(ProgressError);
    expect(() => b.import('{"hello": 1}')).toThrow(ProgressError);
    expect(b.getSnapshot()).toEqual(a.getSnapshot()); // a failed import changes nothing
  });

  it('starts fresh but keeps a copy when stored progress is unreadable', () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEY, '{"version": 99, "lessons": {}}');
    const store = new ProgressStore(storage);
    expect(store.getSnapshot()).toEqual(emptyProgress());
    expect(store.loadError).toMatch(/newer version/);
    expect(storage.getItem(`${STORAGE_KEY}.unreadable`)).toContain('99');
  });

  it('works without storage', () => {
    const store = new ProgressStore(undefined);
    store.reach('x', 'puzzle');
    expect(store.lesson('x')?.reached).toBe('puzzle');
  });

  it('notifies subscribers', () => {
    const store = new ProgressStore(new MemoryStorage());
    let calls = 0;
    const off = store.subscribe(() => calls++);
    store.reach('x', 'explain');
    off();
    store.reach('x', 'puzzle');
    expect(calls).toBe(1);
  });
});
