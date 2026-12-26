import type { ReactNode } from 'react';
import styles from './EmptyState.module.css';

interface Props {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, children, action }: Props) {
  return (
    <div className={styles.empty} role="status">
      <svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true">
        <rect
          x="6"
          y="10"
          width="36"
          height="28"
          rx="4"
          fill="none"
          stroke="var(--border-strong)"
          strokeWidth="2"
        />
        <path d="M14 20h8M14 26h14" stroke="var(--text-faint)" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <h2 className={styles.title}>{title}</h2>
      {children && <div className={styles.body}>{children}</div>}
      {action}
    </div>
  );
}
