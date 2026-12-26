import type { LessonPhase } from '../../progress/schema';
import { phaseIndex } from '../../progress/schema';
import styles from './LessonShell.module.css';

const PHASES: { id: LessonPhase; label: string }[] = [
  { id: 'story', label: 'Story' },
  { id: 'explain', label: 'Learn' },
  { id: 'puzzle', label: 'Puzzle' },
  { id: 'quiz', label: 'Quiz' },
];

/** Story → Learn → Puzzle → Quiz. Phases the learner hasn't reached are locked. */
export function PhaseNav({
  phase,
  step,
  steps,
  reached,
  onGo,
}: {
  phase: LessonPhase;
  step: number;
  steps: number;
  reached: LessonPhase;
  onGo: (phase: LessonPhase) => void;
}) {
  return (
    <nav aria-label="Lesson parts">
      <ol className={styles.phases}>
        {PHASES.map((p, i) => {
          const locked = phaseIndex(p.id) > phaseIndex(reached);
          const current = p.id === phase;
          const done = phaseIndex(p.id) < phaseIndex(reached) && !current;
          return (
            <li key={p.id}>
              <button
                type="button"
                className={[styles.phase, current ? styles.phaseNow : '', done ? styles.phaseDone : ''].join(
                  ' ',
                )}
                aria-current={current ? 'step' : undefined}
                disabled={locked}
                onClick={() => onGo(p.id)}
                title={locked ? 'Finish the earlier parts first' : undefined}
              >
                <span className={styles.phaseNum} aria-hidden="true">
                  {done ? '✓' : i + 1}
                </span>
                {p.label}
                {p.id === 'explain' && current && (
                  <span className={styles.phaseStep}>
                    {step + 1}/{steps}
                  </span>
                )}
                {locked && <span className="visually-hidden"> (locked)</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
