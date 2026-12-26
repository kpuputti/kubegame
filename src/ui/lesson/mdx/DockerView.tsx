import { useMemo } from 'react';
import { playLines, startState, type DockerSpec, type StartSpec } from '../../../lessons/transcript';
import { DockerDiagram } from '../../docker/DockerDiagram';
import styles from './ClusterView.module.css';

export interface DockerViewProps {
  /** Lines run before showing (commands, `@wait N`, `@edit <file> <old> -> <new>`). */
  commands?: string[];
  docker?: boolean | DockerSpec;
  /** Course workspace in the working directory (e.g. "sprout-api"). */
  workspace?: string;
  /** Machine name shown on the host box. */
  host?: string;
  /** Show this registry's contents too. */
  registry?: string;
  caption?: string;
  seed?: number;
}

/** A Docker machine's images and containers after some commands, inside an explainer step. */
export function DockerView({
  commands = [],
  docker,
  workspace,
  host,
  registry,
  caption,
  seed,
}: DockerViewProps) {
  const key = JSON.stringify({ commands, docker: docker ?? true, workspace, seed });
  const state = useMemo(() => {
    const { commands: c, ...spec } = JSON.parse(key) as { commands: string[] } & StartSpec;
    return playLines(c, startState(spec));
  }, [key]);
  return (
    <figure className={styles.view}>
      <DockerDiagram
        state={state}
        {...(host ? { host } : {})}
        {...(registry ? { registry } : {})}
        className={styles.docker}
      />
      {caption && <figcaption className={styles.caption}>{caption}</figcaption>}
    </figure>
  );
}
