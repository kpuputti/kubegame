import { useId, useState } from 'react';
import { RichText } from '../RichText';
import type { ChoiceOption } from '../../../lessons/types';
import styles from './Quiz.module.css';

export interface OptionListProps {
  options: readonly ChoiceOption[];
  /** Display order (option ids). */
  order: readonly string[];
  /** The chosen option once answered. */
  answered?: string | undefined;
  onAnswer: (optionId: string) => void;
  submitLabel?: string;
}

/** Radio options with a submit button; after answering, marks right and wrong and shows explanations. */
export function OptionList({
  options,
  order,
  answered,
  onAnswer,
  submitLabel = 'Check answer',
}: OptionListProps) {
  const [picked, setPicked] = useState<string | undefined>(answered);
  const name = useId();
  const byId = new Map(options.map((o) => [o.id, o]));
  const shown = order.map((id) => byId.get(id)!).filter(Boolean);
  const done = answered !== undefined;

  return (
    <form
      className={styles.options}
      onSubmit={(e) => {
        e.preventDefault();
        if (picked && !done) onAnswer(picked);
      }}
    >
      <fieldset disabled={done}>
        <legend className="visually-hidden">Answers</legend>
        {shown.map((o) => {
          const state = !done
            ? ''
            : o.correct
              ? styles.right
              : o.id === answered
                ? styles.wrong
                : styles.other;
          return (
            <label key={o.id} className={`${styles.option} ${state}`}>
              <input
                type="radio"
                name={name}
                value={o.id}
                checked={picked === o.id}
                onChange={() => setPicked(o.id)}
              />
              <span className={styles.optionText}>
                <RichText text={o.text} />
                {done && (o.correct || o.id === answered) && (
                  <span className={styles.explanation}>
                    <strong>{o.correct ? 'Correct. ' : 'Not quite. '}</strong>
                    <RichText text={o.explanation} />
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </fieldset>
      {!done && (
        <button type="submit" className={styles.primary} disabled={!picked}>
          {submitLabel}
        </button>
      )}
    </form>
  );
}
