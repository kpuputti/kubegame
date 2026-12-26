import type { ReactNode } from 'react';
import styles from './Page.module.css';

interface Props {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
}

/** Centered, readable-width page used by the course map and cheat sheet. */
export function Page({ title, subtitle, children }: Props) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1>{title}</h1>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </header>
      {children}
    </div>
  );
}
