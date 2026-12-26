import { SPEEDS, type SimSession } from '../sim/session';
import { useSessionSnapshot } from '../sim/useSession';
import styles from './TimeControls.module.css';

function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m ? `${m}m${String(s).padStart(2, '0')}s` : `${s}s`;
}

/** Play / pause / step / speed for the sim clock, plus the tick counter. */
export function TimeControls({ session }: { session: SimSession }) {
  const { playing, speed, state } = useSessionSnapshot(session);
  return (
    <div className={styles.bar} role="group" aria-label="Simulation time">
      <button
        type="button"
        className={styles.play}
        onClick={() => session.togglePlay()}
        aria-pressed={playing}
        aria-label={playing ? 'Pause simulation' : 'Play simulation'}
        title={playing ? 'Pause' : 'Play'}
      >
        {playing ? (
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <rect x="3" y="2" width="3.5" height="12" rx="1" fill="currentColor" />
            <rect x="9.5" y="2" width="3.5" height="12" rx="1" fill="currentColor" />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M4 2.5v11l9.5-5.5z" fill="currentColor" />
          </svg>
        )}
      </button>
      <button
        type="button"
        className={styles.button}
        onClick={() => session.step()}
        disabled={playing}
        aria-label="Step one second"
        title="Step one second"
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M3 2.5v11l7.5-5.5z" fill="currentColor" />
          <rect x="11" y="2.5" width="2.5" height="11" rx="1" fill="currentColor" />
        </svg>
        <span>Step</span>
      </button>
      <label className={styles.speed}>
        <span>Speed</span>
        <select name="speed" value={speed} onChange={(e) => session.setSpeed(Number(e.target.value))}>
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s}×
            </option>
          ))}
        </select>
      </label>
      <output
        className={styles.clock}
        aria-live="off"
        title={`Tick ${state.tick}: one tick is one simulated second`}
      >
        <span className={styles.clockLabel}>t =</span> {formatClock(state.tick)}
      </output>
    </div>
  );
}
