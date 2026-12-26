import type { OutputChunk } from '../../cli/types';
import styles from './Terminal.module.css';

/** How a chunk is styled: normal output, errors, warnings, or a note from the simulator itself. */
export function chunkTone(c: OutputChunk): 'out' | 'err' | 'warn' | 'sim' {
  if (c.text.startsWith('kubegame:')) return 'sim';
  if (c.stream === 'out') return 'out';
  if (/^Warning:/.test(c.text)) return 'warn';
  return 'err';
}

// A column header like `NAME   READY   STATUS` or `CONTAINER ID   IMAGE`: upper-case
// words, with at least two columns separated by two or more spaces.
const HEADER_CELL = '[A-Z][A-Z0-9()/.-]*(?: [A-Z0-9()/.-]+)*';
const TABLE_HEADER = new RegExp(`^${HEADER_CELL}(?: {2,}${HEADER_CELL})+ *$`);

/** Output that starts with a column header: shown without wrapping, so its columns stay aligned. */
export function isTable(text: string): boolean {
  return TABLE_HEADER.test(text.split('\n', 1)[0] ?? '');
}

export function OutputLines({ chunks, upToTick }: { chunks: OutputChunk[]; upToTick?: number | undefined }) {
  const shown = upToTick === undefined ? chunks : chunks.filter((c) => (c.atTick ?? 0) <= upToTick);
  if (!shown.length) return null;
  return (
    <pre className={styles.output}>
      {shown.map((c, i) => (
        <span
          key={i}
          className={isTable(c.text) ? `${styles[chunkTone(c)]} ${styles.table}` : styles[chunkTone(c)]}
        >
          {c.text}
          {'\n'}
        </span>
      ))}
    </pre>
  );
}
