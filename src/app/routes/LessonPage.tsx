import { Suspense, use, useCallback } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { findMeta, lessonMetas, lessonStatus, loadLesson } from '../../lessons/registry';
import type { Lesson } from '../../lessons/types';
import { phaseIndex, type LessonPhase } from '../../progress/schema';
import { useProgress, useProgressStore } from '../../progress/useProgress';
import { EmptyState } from '../../ui/common/EmptyState';
import { Page } from '../../ui/common/Page';
import { LessonShell, type LessonLocation } from '../../ui/lesson/LessonShell';

const PHASES: readonly LessonPhase[] = ['story', 'explain', 'puzzle', 'quiz'];
const cache = new Map<string, Promise<Lesson | undefined>>();

function lessonPromise(id: string): Promise<Lesson | undefined> {
  let p = cache.get(id);
  if (!p) {
    p = loadLesson(id);
    cache.set(id, p);
  }
  return p;
}

export function LessonPage() {
  const { lessonId = '' } = useParams();
  const meta = findMeta(lessonId);
  const progress = useProgress();

  if (!meta) {
    return (
      <Page title="Lesson">
        <EmptyState
          title={`Lesson "${lessonId}" not found`}
          action={<Link to="/">Back to the course map</Link>}
        >
          This lesson doesn&apos;t exist.
        </EmptyState>
      </Page>
    );
  }
  if (lessonStatus(meta, progress) === 'locked') {
    const missing = meta.prerequisites.map((p) => findMeta(p)?.title ?? p).join(', ');
    return (
      <Page title={meta.title}>
        <EmptyState title="This lesson is locked" action={<Link to="/">Back to the course map</Link>}>
          Finish {missing} first.
        </EmptyState>
      </Page>
    );
  }
  return (
    <Suspense fallback={<p className="visually-hidden">Loading the lesson…</p>}>
      <LoadedLesson id={meta.id} />
    </Suspense>
  );
}

function LoadedLesson({ id }: { id: string }) {
  const lesson = use(lessonPromise(id));
  const store = useProgressStore();
  const progress = useProgress();
  const [params, setParams] = useSearchParams();

  const navigate = useCallback(
    (to: LessonLocation) => {
      store.reach(id, to.phase);
      const next: Record<string, string> = { phase: to.phase };
      if (to.phase === 'explain') next.step = String(to.step);
      if (to.fromQuiz) next.from = 'quiz';
      setParams(next);
    },
    [id, setParams, store],
  );
  const onPuzzleSolved = useCallback(() => store.solvePuzzle(id), [id, store]);
  const onQuizFinished = useCallback(
    (correct: number, total: number, passed: boolean) =>
      store.recordQuiz(id, correct / total, passed, new Date()),
    [id, store],
  );

  if (!lesson) {
    return (
      <Page title="Lesson">
        <EmptyState
          title="This lesson could not be loaded"
          action={<Link to="/">Back to the course map</Link>}
        >
          Some of its files are missing.
        </EmptyState>
      </Page>
    );
  }

  const entry = progress.lessons[id];
  const reached: LessonPhase = entry?.completedAt ? 'quiz' : (entry?.reached ?? 'story');
  const asked = PHASES.includes(params.get('phase') as LessonPhase)
    ? (params.get('phase') as LessonPhase)
    : reached;
  // Don't let a URL skip ahead of what the learner has reached.
  if (phaseIndex(asked) > phaseIndex(reached)) return <Navigate to={`?phase=${reached}`} replace />;
  const step = Math.max(0, Number.parseInt(params.get('step') ?? '0', 10) || 0);
  const location: LessonLocation = {
    phase: asked,
    step,
    ...(params.get('from') === 'quiz' ? { fromQuiz: true } : {}),
  };
  const index = lessonMetas.findIndex((m) => m.id === id);

  return (
    <LessonShell
      key={id}
      lesson={lesson}
      location={location}
      reached={reached}
      navigate={navigate}
      onPuzzleSolved={onPuzzleSolved}
      onQuizFinished={onQuizFinished}
      next={lessonMetas[index + 1]}
    />
  );
}
