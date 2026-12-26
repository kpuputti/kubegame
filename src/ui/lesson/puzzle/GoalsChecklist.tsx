import type { PuzzleStatus } from '../../../lessons/puzzle';
import { RichText } from '../RichText';
import styles from './Puzzle.module.css';

function Check({ done }: { done: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      aria-hidden="true"
      className={done ? styles.checkDone : styles.check}
    >
      <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
      {done && (
        <path
          d="M4.5 8.2 7 10.6l4.6-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

/** Live goals and rules. Updates as the cluster changes. */
export function GoalsChecklist({ status }: { status: PuzzleStatus }) {
  const done = status.goals.filter((g) => g.done).length;
  return (
    <section className={styles.goals} aria-label="Goals">
      <h3 className={styles.sectionTitle}>
        Goals{' '}
        <span className={styles.count}>
          {done}/{status.goals.length}
        </span>
      </h3>
      <ul className={styles.goalList}>
        {status.goals.map((g) => (
          <li key={g.id} className={g.done ? styles.goalDone : undefined}>
            <Check done={g.done} />
            <span>
              <RichText text={g.label} />
              <span className="visually-hidden">{g.done ? ' (done)' : ' (not yet)'}</span>
            </span>
          </li>
        ))}
      </ul>
      {status.rules.length > 0 && (
        <ul className={styles.ruleList} aria-label="Rules">
          {status.rules.map((r) => (
            <li key={r.id} className={r.broken ? styles.ruleBroken : undefined}>
              <span className={styles.ruleMark} aria-hidden="true">
                {r.broken ? '✕' : '•'}
              </span>
              <span>
                <RichText text={r.label} />
                {r.broken && (
                  <span className={styles.ruleWhy} role="alert">
                    <RichText text={r.broken} />
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
