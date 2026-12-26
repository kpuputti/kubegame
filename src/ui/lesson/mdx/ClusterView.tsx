import { useEffect, useState } from 'react';
import { sproutwiseImages } from '../../../content/images';
import { createState } from '../../../sim/state';
import { ControlPlaneLayer } from '../../controlplane/ControlPlaneLayer';
import { ClusterDiagram } from '../../diagram/ClusterDiagram';
import { runInSession } from '../../sim/script';
import { SimSession } from '../../sim/session';
import { useSessionSnapshot } from '../../sim/useSession';
import { TimeControls } from '../../time/TimeControls';
import styles from './ClusterView.module.css';

export interface ClusterViewProps {
  /** Lines run when the view starts (and on replay): commands, `@wait N`, `@node-down <node>`, `@node-up <node>`. */
  commands?: string[];
  /** Files in the working directory, for `kubectl apply -f`. */
  files?: Record<string, string>;
  /** Sim seconds to run before showing, so the view starts settled. */
  settle?: number;
  /** Number of worker nodes (default 3). */
  nodes?: number;
  caption?: string;
  /** Show the control plane flow of the last command. */
  controlPlane?: boolean;
  seed?: number;
}

function build({ commands = [], files = {}, settle = 0, nodes = 3, seed = 1 }: ClusterViewProps): SimSession {
  const session = new SimSession(
    createState({
      seed,
      files,
      images: sproutwiseImages(),
      nodes: Array.from({ length: nodes }, (_, i) => ({ name: `node-${i + 1}` })),
    }),
    { speed: 2 },
  );
  for (const c of commands) runInSession(session, c);
  for (let i = 0; i < settle; i++) session.step();
  return session;
}

/** A small live cluster inside an explainer step. */
export function ClusterView(props: ClusterViewProps) {
  const [session, setSession] = useState(() => build(props));
  const { state, lastFlow } = useSessionSnapshot(session);
  useEffect(() => () => session.dispose(), [session]);
  const replay = () => {
    session.dispose();
    setSession(build(props));
  };
  return (
    <figure className={styles.view}>
      <div className={styles.bar}>
        <TimeControls session={session} />
        {(props.commands?.length ?? 0) > 0 && (
          <button type="button" className={styles.replay} onClick={replay}>
            Start over
          </button>
        )}
      </div>
      {props.controlPlane && <ControlPlaneLayer flow={lastFlow} />}
      <ClusterDiagram state={state} className={styles.diagram} />
      {props.caption && <figcaption className={styles.caption}>{props.caption}</figcaption>}
    </figure>
  );
}
