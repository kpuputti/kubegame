import { NavLink, Outlet } from 'react-router';
import styles from './Layout.module.css';

export function Layout() {
  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#main">
        Skip to content
      </a>
      <header className={styles.topbar}>
        <NavLink to="/" className={styles.brand} aria-label="kubegame home">
          <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
            <path
              d="M16 5 25.5 10.5v11L16 27l-9.5-5.5v-11Z"
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <circle cx="16" cy="16" r="3.4" fill="var(--ok)" />
          </svg>
          <span>kubegame</span>
        </NavLink>
        <nav aria-label="Main" className={styles.nav}>
          <NavLink to="/" end className={({ isActive }) => (isActive ? styles.active : undefined)}>
            Course
          </NavLink>
          <NavLink to="/cheatsheet" className={({ isActive }) => (isActive ? styles.active : undefined)}>
            Cheat sheet
          </NavLink>
        </nav>
      </header>
      <main id="main" className={styles.main} tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}
