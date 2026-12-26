import { useEffect, useRef } from 'react';
import type { StepBlock } from './split';
import styles from './LessonShell.module.css';

export interface ExplainerViewProps {
  steps: StepBlock[];
  index: number;
  fromQuiz: boolean;
  onIndex: (index: number) => void;
  onDone: () => void;
  onBackToQuiz: () => void;
}

/** One explainer step at a time, with back / next. */
export function ExplainerView({ steps, index, fromQuiz, onIndex, onDone, onBackToQuiz }: ExplainerViewProps) {
  const step = steps[index]!;
  const last = index === steps.length - 1;
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className={styles.scroll}>
      <article className={styles.page}>
        <div className={styles.stepDots} aria-hidden="true">
          {steps.map((s, i) => (
            <span
              key={s.id}
              className={i === index ? styles.stepDotNow : i < index ? styles.stepDotDone : styles.stepDot}
            />
          ))}
        </div>
        <p className={styles.stepLabel}>
          Step {index + 1} of {steps.length}
        </p>
        <h2 ref={headingRef} tabIndex={-1} className={styles.stepTitle}>
          {step.title}
        </h2>
        <div className={styles.prose}>{step.content}</div>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            disabled={index === 0}
            onClick={() => onIndex(index - 1)}
          >
            Back
          </button>
          {fromQuiz && (
            <button type="button" className={styles.secondary} onClick={onBackToQuiz}>
              Back to the quiz
            </button>
          )}
          {last ? (
            <button type="button" className={styles.primary} onClick={onDone}>
              On to the puzzle
            </button>
          ) : (
            <button type="button" className={styles.primary} onClick={() => onIndex(index + 1)}>
              Next
            </button>
          )}
        </div>
      </article>
    </div>
  );
}
