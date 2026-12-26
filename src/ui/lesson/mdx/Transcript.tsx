import { useMemo } from 'react';
import { buildTranscript, editLabel, waitLabel } from '../../../lessons/transcript';
import styles from './Transcript.module.css';

export interface TranscriptProps {
  /** Commands, `@wait <seconds>` or `@edit <file> <old> -> <new>`. Output comes from the simulator. */
  lines: string[];
  /** Files in the working directory (shown above the session), e.g. a manifest to apply. */
  files?: Record<string, string>;
  seed?: number;
  nodes?: number;
  /** Short description, shown below and used as the accessible name. */
  caption?: string;
  /** Output lines containing any of these strings are highlighted (to point at what matters in long output). */
  highlight?: string[];
}

function OutputLines({ text, highlight }: { text: string; highlight: readonly string[] }) {
  if (highlight.length === 0) return <>{text}</>;
  return (
    <>
      {text.split('\n').map((line, i) => (
        <span key={i}>
          {i > 0 && '\n'}
          {highlight.some((h) => line.includes(h)) ? <mark className={styles.mark}>{line}</mark> : line}
        </span>
      ))}
    </>
  );
}

/** A terminal session shown in an explainer step, with real simulator output. */
export function Transcript({ lines, files, seed, nodes, caption, highlight = [] }: TranscriptProps) {
  // MDX passes fresh arrays on every render; key the (deterministic) run on their content.
  const key = JSON.stringify({ lines, files, seed, nodes });
  const entries = useMemo(() => {
    const p = JSON.parse(key) as Omit<TranscriptProps, 'caption'>;
    return buildTranscript(p.lines, {
      ...(p.seed !== undefined ? { seed: p.seed } : {}),
      ...(p.nodes ? { nodes: p.nodes } : {}),
      ...(p.files ? { files: p.files } : {}),
    });
  }, [key]);
  return (
    <figure className={styles.transcript}>
      {Object.entries(files ?? {}).map(([name, content]) => (
        <div key={name} className={styles.file}>
          <div className={styles.fileName}>{name}</div>
          <pre className={styles.fileBody} tabIndex={0} aria-label={`File ${name}`}>
            <code>{content.replace(/\n$/, '')}</code>
          </pre>
        </div>
      ))}
      <div className={styles.scroll} tabIndex={0} role="group" aria-label={caption ?? 'Terminal session'}>
        {entries.map((e, i) =>
          e.kind === 'wait' ? (
            <p key={i} className={styles.wait}>
              … {waitLabel(e.seconds)}
            </p>
          ) : e.kind === 'edit' ? (
            <p key={i} className={styles.wait}>
              ✎ {editLabel(e)}
            </p>
          ) : (
            <div key={i} className={styles.entry}>
              <pre className={styles.command}>
                <span className={styles.prompt} aria-hidden="true">
                  ${' '}
                </span>
                <code>{e.command}</code>
              </pre>
              {e.output && (
                <pre className={e.exitCode === 0 ? styles.output : `${styles.output} ${styles.error}`}>
                  <OutputLines text={e.output} highlight={highlight} />
                </pre>
              )}
            </div>
          ),
        )}
      </div>
      {caption && <figcaption className={styles.caption}>{caption}</figcaption>}
    </figure>
  );
}
