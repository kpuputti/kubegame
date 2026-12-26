import { useMemo } from 'react';
import {
  buildTranscript,
  editLabel,
  startState,
  waitLabel,
  type DockerSpec,
  type StartSpec,
} from '../../../lessons/transcript';
import styles from './Transcript.module.css';

export interface TranscriptProps {
  /** Commands, `@wait <seconds>`, `@edit <file> <old> -> <new>` or `@node-down <node>` / `@node-up <node>`. Output comes from the simulator. */
  lines: string[];
  /** Files in the working directory (shown above the session), e.g. a manifest to apply. */
  files?: Record<string, string>;
  /** Show `files` above the session (default true). Turn off when the text already showed the same file. */
  showFiles?: boolean;
  seed?: number;
  nodes?: number;
  /** Run on a Docker machine with the course's images; `{ pulled: [...] }` to have some already pulled, `{ apps: true }` for sprout-api/sprout-web on the registry. */
  docker?: boolean | DockerSpec;
  /** A course workspace (e.g. "sprout-api") whose files are in the working directory. Implies `docker`. */
  workspace?: string;
  /** Workspace files to show above the session (as they are at the start). */
  show?: string[];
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
export function Transcript({
  lines,
  files,
  showFiles = true,
  seed,
  nodes,
  docker,
  workspace,
  show = [],
  caption,
  highlight = [],
}: TranscriptProps) {
  // MDX passes fresh arrays on every render; key the (deterministic) run on their content.
  const key = JSON.stringify({ lines, files, seed, nodes, docker, workspace });
  const { entries, startFiles } = useMemo(() => {
    const { lines: l, ...spec } = JSON.parse(key) as Pick<TranscriptProps, 'lines'> & StartSpec;
    const start = startState(spec);
    return { entries: buildTranscript(l, { state: start }), startFiles: start.files };
  }, [key]);
  const cards: [string, string][] = [
    ...show.map((name): [string, string] => [name, startFiles[name] ?? '']),
    ...(showFiles ? Object.entries(files ?? {}) : []),
  ];
  return (
    <figure className={styles.transcript}>
      {cards.map(([name, content]) => (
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
          ) : e.kind === 'fault' ? (
            <p key={i} className={`${styles.wait} ${styles.fault}`}>
              ⚡ {e.label}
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
