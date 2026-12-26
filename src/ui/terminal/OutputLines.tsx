import type { OutputChunk } from '../../cli/types';
import styles from './Terminal.module.css';

/** How a chunk is styled: normal output, errors, warnings, or a note from the simulator itself. */
export function chunkTone(c: OutputChunk): 'out' | 'err' | 'warn' | 'sim' {
  if (c.text.startsWith('kubegame:')) return 'sim';
  if (c.stream === 'out') return 'out';
  if (/^Warning:/.test(c.text)) return 'warn';
  return 'err';
}

export function OutputLines({ chunks, upToTick }: { chunks: OutputChunk[]; upToTick?: number | undefined }) {
  const shown = upToTick === undefined ? chunks : chunks.filter((c) => (c.atTick ?? 0) <= upToTick);
  if (!shown.length) return null;
  return (
    <pre className={styles.output}>
      {shown.map((c, i) => (
        <span key={i} className={styles[chunkTone(c)]}>
          {c.text}
          {'\n'}
        </span>
      ))}
    </pre>
  );
}
