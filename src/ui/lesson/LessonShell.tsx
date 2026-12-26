import { useCallback, useMemo, useState } from 'react';
import type { LessonPhase } from '../../progress/schema';
import { phaseIndex } from '../../progress/schema';
import type { Lesson, LessonMeta } from '../../lessons/types';
import { ExplainerView } from './ExplainerView';
import { lessonComponents } from './mdx';
import { PhaseNav } from './PhaseNav';
import { PuzzleWorkspace } from './puzzle/PuzzleWorkspace';
import { QuizView } from './quiz/QuizView';
import { newRun, type QuizRun } from './quiz/run';
import { splitLesson } from './split';
import styles from './LessonShell.module.css';

export interface LessonLocation {
  phase: LessonPhase;
  step: number;
  /** Set when the learner jumped to an explainer step from the quiz. */
  fromQuiz?: boolean;
}

export interface LessonShellProps {
  lesson: Lesson;
  location: LessonLocation;
  /** Furthest phase the learner may open. */
  reached: LessonPhase;
  navigate: (to: LessonLocation) => void;
  onPuzzleSolved: () => void;
  onQuizFinished: (correct: number, total: number, passed: boolean) => void;
  next?: LessonMeta | undefined;
}

export function LessonShell({
  lesson,
  location,
  reached,
  navigate,
  onPuzzleSolved,
  onQuizFinished,
  next,
}: LessonShellProps) {
  const blocks = useMemo(() => splitLesson(lesson.Content, lessonComponents), [lesson.Content]);
  const [run, setRun] = useState<QuizRun>(() => newRun(lesson.quiz, 0));
  const stepTitles = useMemo(() => Object.fromEntries(blocks.steps.map((s) => [s.id, s.title])), [blocks]);
  const { phase, step } = location;

  const review = useCallback(
    (stepId: string) => {
      const i = blocks.steps.findIndex((s) => s.id === stepId);
      navigate({ phase: 'explain', step: Math.max(0, i), fromQuiz: true });
    },
    [blocks, navigate],
  );

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.number}>Lesson {lesson.meta.order}</span>
          <h1 className={styles.title}>{lesson.meta.title}</h1>
        </div>
        <PhaseNav
          phase={phase}
          step={step}
          steps={blocks.steps.length}
          reached={reached}
          onGo={(p) => navigate({ phase: p, step: 0 })}
        />
      </header>

      {phase === 'story' && (
        <div className={styles.scroll}>
          <div className={styles.page}>
            <p className={styles.kicker}>{lesson.meta.summary}</p>
            {blocks.story}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.primary}
                onClick={() => navigate({ phase: 'explain', step: 0 })}
                autoFocus
              >
                Let&apos;s go
              </button>
            </div>
          </div>
        </div>
      )}

      {phase === 'explain' && blocks.steps[step] && (
        <ExplainerView
          key={step}
          steps={blocks.steps}
          index={step}
          fromQuiz={location.fromQuiz === true}
          onIndex={(i) =>
            navigate({ phase: 'explain', step: i, ...(location.fromQuiz ? { fromQuiz: true } : {}) })
          }
          onDone={() => navigate({ phase: 'puzzle', step: 0 })}
          onBackToQuiz={() => navigate({ phase: 'quiz', step: 0 })}
        />
      )}

      {phase === 'puzzle' && (
        <PuzzleWorkspace
          puzzle={lesson.puzzle}
          onSolved={onPuzzleSolved}
          onContinue={() => navigate({ phase: 'quiz', step: 0 })}
        />
      )}

      {phase === 'quiz' && (
        <div className={styles.scroll}>
          <QuizView
            quiz={lesson.quiz}
            run={run}
            onChange={setRun}
            stepTitles={stepTitles}
            onReview={review}
            onFinished={onQuizFinished}
            onRetry={() => setRun(newRun(lesson.quiz, run.attempt + 1))}
            next={next}
          />
        </div>
      )}

      {phaseIndex(phase) > phaseIndex(reached) && (
        <p className="visually-hidden">This part is not unlocked yet.</p>
      )}
    </div>
  );
}
