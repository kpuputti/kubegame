import type { ReactNode } from 'react';
import { CAST, type CharacterId } from '../../../content/cast';
import styles from './Story.module.css';

/** The story hook: a short scene of dialogue lines. */
export function Story({ children }: { children?: ReactNode }) {
  return <div className={styles.story}>{children}</div>;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2);
}

/** One line of dialogue, spoken by a character from the cast. */
export function Line({ who, children }: { who: CharacterId; children?: ReactNode }) {
  const c = CAST[who];
  const style = { '--hue': c.hue } as React.CSSProperties;
  if ('machine' in c && c.machine) {
    return (
      <div className={styles.machine} style={style}>
        <span className={styles.machineName}>{c.name.toLowerCase()}:</span> {children}
      </div>
    );
  }
  return (
    <div className={styles.line} style={style}>
      <div className={styles.avatar} aria-hidden="true">
        {initials(c.name)}
      </div>
      <div className={styles.bubble}>
        <div className={styles.who}>
          <span className={styles.name}>{c.name}</span>
          <span className={styles.role}>{c.role}</span>
        </div>
        <div className={styles.text}>{children}</div>
      </div>
    </div>
  );
}
