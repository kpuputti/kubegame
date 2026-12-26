// Dev-only sandbox wiring every interactive component to one simulation.
// Registered in the router only when import.meta.env.DEV.

import { useCallback, useState } from 'react';
import { createState } from '../../sim/state';
import { killNode, restoreNode } from '../../sim/faults';
import { ControlPlaneLayer } from '../../ui/controlplane/ControlPlaneLayer';
import { ClusterDiagram } from '../../ui/diagram/ClusterDiagram';
import { YamlEditor } from '../../ui/editor/YamlEditor';
import { ReasoningLog } from '../../ui/log/ReasoningLog';
import { useNewSession, useSessionSnapshot } from '../../ui/sim/useSession';
import { Terminal } from '../../ui/terminal/Terminal';
import { TimeControls } from '../../ui/time/TimeControls';
import styles from './PlaygroundPage.module.css';

const FILE = 'web.yaml';
const STARTER = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 3
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: web
          image: nginx:1.27
          ports:
            - containerPort: 80
`;

const SCENARIO = [
  'kubectl create deployment web --image=nginx:1.27 --replicas=3',
  'kubectl scale deployment web --replicas=30',
  'kubectl set image deployment/web nginx=nginx:1.28',
  'kubectl expose deployment web --port=80',
];

export function PlaygroundPage() {
  const session = useNewSession(() => createState({ seed: 7 }));
  const { state, lastFlow } = useSessionSnapshot(session);
  const [showControlPlane, setShowControlPlane] = useState(false);
  const onApply = useCallback((text: string) => session.applyFile(FILE, text), [session]);
  const onChange = useCallback((text: string) => session.writeFile(FILE, text), [session]);
  const nodes = Object.keys(state.nodeRuntime);

  return (
    <div className={styles.page}>
      <div className={styles.left}>
        <Terminal session={session} autoFocus className={styles.terminal} />
        <YamlEditor
          fileName={FILE}
          initialText={STARTER}
          onApply={onApply}
          onChange={onChange}
          className={styles.editor}
        />
      </div>
      <div className={styles.right}>
        <div className={styles.toolbar}>
          <TimeControls session={session} />
          <label className={styles.toggle}>
            <input
              type="checkbox"
              name="control-plane"
              checked={showControlPlane}
              onChange={(e) => setShowControlPlane(e.target.checked)}
            />
            Control plane
          </label>
          <div className={styles.faults} role="group" aria-label="Node faults">
            {nodes.map((n) => {
              const up = state.nodeRuntime[n]!.up;
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => session.mutate((d) => void (up ? killNode(d, n) : restoreNode(d, n)))}
                >
                  {up ? `Kill ${n}` : `Restore ${n}`}
                </button>
              );
            })}
          </div>
        </div>
        <div className={styles.suggest} role="group" aria-label="Scenario commands">
          {SCENARIO.map((c) => (
            <button key={c} type="button" onClick={() => session.suggest(c)}>
              {c}
            </button>
          ))}
        </div>
        <ClusterDiagram
          state={state}
          className={styles.diagram}
          overlay={showControlPlane ? <ControlPlaneLayer flow={lastFlow} /> : undefined}
        />
        <div className={styles.log}>
          <ReasoningLog log={state.log} />
        </div>
      </div>
    </div>
  );
}
