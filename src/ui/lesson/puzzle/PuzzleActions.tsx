import { useId, type ReactNode } from 'react';
import type { PuzzleAction } from '../../../lessons/types';
import type { SimState } from '../../../sim/types';
import styles from './Puzzle.module.css';

function available(action: PuzzleAction, state: SimState): boolean {
  if (!action.availableWhen) return true;
  try {
    return action.availableWhen(state);
  } catch {
    return false;
  }
}

/** Buttons that change the world around the cluster (e.g. plug a node back in). */
export function PuzzleActions({
  actions,
  state,
  onRun,
}: {
  actions: readonly PuzzleAction[];
  state: SimState;
  onRun: (line: string) => void;
}): ReactNode {
  const id = useId();
  return (
    <div className={styles.actions} role="group" aria-label="Actions">
      {actions.map((a, i) => {
        const ready = available(a, state);
        const waitId = `${id}-wait-${i}`;
        return (
          <span key={a.line} className={styles.action}>
            <button
              type="button"
              disabled={!ready}
              aria-describedby={ready ? undefined : waitId}
              onClick={() => onRun(a.line)}
            >
              {a.label}
            </button>
            {!ready && a.waitLabel && (
              <span id={waitId} className={styles.actionWait}>
                {a.waitLabel}
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}
