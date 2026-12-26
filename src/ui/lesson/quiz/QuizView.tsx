import { useEffect, useRef } from 'react';
import { RichText } from '../RichText';
import { Link } from 'react-router';
import { passed, requiredCorrect } from '../../../lessons/quiz';
import type { LessonMeta, QuizDef } from '../../../lessons/types';
import { FixView } from './FixView';
import { OptionList } from './OptionList';
import { PredictView } from './PredictView';
import { score, type QuizAnswer, type QuizRun } from './run';
import styles from './Quiz.module.css';

export interface QuizViewProps {
  quiz: QuizDef;
  run: QuizRun;
  onChange: (run: QuizRun) => void;
  /** Step titles by id, for "review" links. */
  stepTitles: Record<string, string>;
  onReview: (stepId: string) => void;
  /** Called once when an attempt finishes. */
  onFinished: (correct: number, total: number, passed: boolean) => void;
  onRetry: () => void;
  next?: LessonMeta | undefined;
}

const KIND_LABEL = { choice: 'Multiple choice', predict: 'Predict the outcome', fix: 'Fix it' } as const;

export function QuizView({
  quiz,
  run,
  onChange,
  stepTitles,
  onReview,
  onFinished,
  onRetry,
  next,
}: QuizViewProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const item = run.items[run.index]!;
  const answer = run.answers[item.id];
  const total = run.items.length;

  useEffect(() => {
    headingRef.current?.focus();
  }, [run.index, run.finished]);

  const record = (a: QuizAnswer) => onChange({ ...run, answers: { ...run.answers, [item.id]: a } });

  if (run.finished) {
    const correct = score(run);
    const ok = passed(quiz, correct);
    const missed = run.items.filter((q) => !run.answers[q.id]?.correct);
    return (
      <div className={styles.summary}>
        <h2 ref={headingRef} tabIndex={-1} className={ok ? styles.passTitle : styles.failTitle}>
          {ok ? 'Lesson complete!' : 'Not quite there yet'}
        </h2>
        <p className={styles.scoreLine}>
          You got <strong>{correct}</strong> of {total} right. {requiredCorrect(quiz)} needed to pass.
        </p>
        {missed.length > 0 && (
          <div className={styles.missed}>
            <h3>{ok ? 'Worth another look' : 'Review these, then try again'}</h3>
            <ul>
              {missed.map((q) => (
                <li key={q.id}>
                  <RichText text={q.prompt} />
                  {q.stepRef && stepTitles[q.stepRef] && (
                    <button type="button" className={styles.reviewLink} onClick={() => onReview(q.stepRef!)}>
                      Review: {stepTitles[q.stepRef]}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className={styles.summaryActions}>
          {ok ? (
            next ? (
              <Link className={styles.primaryLink} to={`/lesson/${next.id}`}>
                Next lesson: {next.title}
              </Link>
            ) : (
              <Link className={styles.primaryLink} to="/">
                Back to the course map
              </Link>
            )
          ) : (
            <button type="button" className={styles.primary} onClick={onRetry}>
              Try again (questions reshuffled)
            </button>
          )}
          {ok && (
            <Link className={styles.secondaryLink} to="/cheatsheet">
              See the cheat sheet
            </Link>
          )}
          {ok && missed.length > 0 && (
            <button type="button" className={styles.secondary} onClick={onRetry}>
              Retake the quiz
            </button>
          )}
        </div>
      </div>
    );
  }

  const finish = () => {
    const correct = score(run);
    onFinished(correct, total, passed(quiz, correct));
    onChange({ ...run, finished: true });
  };

  return (
    <div className={styles.quiz}>
      <div className={styles.progress} aria-hidden="true">
        {run.items.map((q, i) => (
          <span
            key={q.id}
            className={
              run.answers[q.id]
                ? run.answers[q.id]!.correct
                  ? styles.dotRight
                  : styles.dotWrong
                : i === run.index
                  ? styles.dotNow
                  : styles.dot
            }
          />
        ))}
      </div>
      <p className={styles.kind}>
        Question {run.index + 1} of {total} · {KIND_LABEL[item.kind]}
      </p>
      <h2 ref={headingRef} tabIndex={-1} className={styles.prompt}>
        <RichText text={item.prompt} />
      </h2>

      {item.kind === 'choice' && (
        <OptionList
          key={`${run.attempt}-${item.id}`}
          options={item.options}
          order={item.order}
          answered={answer?.choice}
          onAnswer={(id) =>
            record({ choice: id, correct: item.options.find((o) => o.id === id)?.correct === true })
          }
        />
      )}
      {item.kind === 'predict' && (
        <PredictView
          key={`${run.attempt}-${item.id}`}
          question={item}
          order={item.order}
          answered={answer?.choice}
          onAnswer={(id, correct) => record({ choice: id, correct })}
        />
      )}
      {item.kind === 'fix' && (
        <FixView
          key={`${run.attempt}-${item.id}`}
          question={item}
          answered={answer}
          onAnswer={(text, correct) => record({ text, correct })}
        />
      )}

      {answer && (
        <div className={styles.after}>
          {!answer.correct && item.stepRef && stepTitles[item.stepRef] && (
            <button type="button" className={styles.reviewLink} onClick={() => onReview(item.stepRef!)}>
              Review: {stepTitles[item.stepRef]}
            </button>
          )}
          {run.index < total - 1 ? (
            <button
              type="button"
              className={styles.primary}
              onClick={() => onChange({ ...run, index: run.index + 1 })}
            >
              Next question
            </button>
          ) : (
            <button type="button" className={styles.primary} onClick={finish}>
              See your score
            </button>
          )}
        </div>
      )}
    </div>
  );
}
