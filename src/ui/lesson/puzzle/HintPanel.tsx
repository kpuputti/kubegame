import { useState } from 'react';
import { RichText } from '../RichText';
import styles from './Puzzle.module.css';

const BUTTONS = ['Show a hint', 'Show a bigger hint', 'Show the answer'];
const LABELS = ['Hint', 'Bigger hint', 'Answer'];

/** Three hint levels, revealed one at a time: nudge → bigger nudge → the full answer. */
export function HintPanel({
  hints,
  onCommand,
}: {
  hints: readonly string[];
  onCommand: (c: string) => void;
}) {
  const [shown, setShown] = useState(0);
  return (
    <section className={styles.hints} aria-label="Hints">
      {hints.slice(0, shown).map((h, i) => (
        <p key={i} className={i === 2 ? styles.answer : styles.hint}>
          <span className={styles.hintLabel}>{LABELS[i]}</span> <RichText text={h} onCommand={onCommand} />
        </p>
      ))}
      {shown < hints.length && (
        <button type="button" className={styles.hintButton} onClick={() => setShown(shown + 1)}>
          {BUTTONS[shown]}
        </button>
      )}
    </section>
  );
}
