import type { ReactNode } from 'react';
import styles from './RichText.module.css';

const COMMAND = /^(kubectl|docker)\s/;

/**
 * Short authored strings (briefs, hints, goals) with `code` spans. Commands
 * in code spans become buttons that type the command into the terminal.
 */
export function RichText({
  text,
  onCommand,
}: {
  text: string;
  onCommand?: (command: string) => void;
}): ReactNode {
  const parts = text.split(/(`[^`]+`)/g);
  return (
    <>
      {parts.map((part, i) => {
        if (!part.startsWith('`') || part.length < 2) return part;
        const code = part.slice(1, -1);
        if (onCommand && COMMAND.test(code)) {
          return (
            <button
              key={i}
              type="button"
              className={styles.command}
              onClick={() => onCommand(code)}
              title="Type this into the terminal"
            >
              <code>{code}</code>
            </button>
          );
        }
        return (
          <code key={i} className={styles.code}>
            {code}
          </code>
        );
      })}
    </>
  );
}
