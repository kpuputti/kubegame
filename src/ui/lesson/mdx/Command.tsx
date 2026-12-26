import type { ReactNode } from 'react';
import styles from './Command.module.css';

/** A command shown in lesson text, as it would be typed at the prompt. Tests run every one in the sim. */
export function Command({ children }: { children?: ReactNode }) {
  return (
    <pre className={styles.command}>
      <span className={styles.prompt} aria-hidden="true">
        ${' '}
      </span>
      <code>{children}</code>
    </pre>
  );
}
