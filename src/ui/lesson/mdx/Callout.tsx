import type { ReactNode } from 'react';
import styles from './Callout.module.css';

export type CalloutKind = 'simplified' | 'note' | 'tip' | 'warning';

const LABELS: Record<CalloutKind, string> = {
  simplified: 'Simplified',
  note: 'Note',
  tip: 'Tip',
  warning: 'Careful',
};

/** A boxed aside. `simplified` marks where the simulator differs from real Kubernetes. */
export function Callout({
  kind = 'note',
  title,
  children,
}: {
  kind?: CalloutKind;
  title?: string;
  children?: ReactNode;
}) {
  return (
    <aside className={`${styles.callout} ${styles[kind]}`} aria-label={title ?? LABELS[kind]}>
      <div className={styles.label}>{title ?? LABELS[kind]}</div>
      <div className={styles.body}>{children}</div>
    </aside>
  );
}
