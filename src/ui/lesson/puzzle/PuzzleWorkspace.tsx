import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { editorFiles, evaluatePuzzle } from '../../../lessons/puzzle';
import type { PuzzleDef } from '../../../lessons/types';
import type { SimState } from '../../../sim/types';
import { ControlPlaneLayer } from '../../controlplane/ControlPlaneLayer';
import { ClusterDiagram } from '../../diagram/ClusterDiagram';
import { DockerDiagram } from '../../docker/DockerDiagram';
import { YamlEditor } from '../../editor/YamlEditor';
import { ReasoningLog } from '../../log/ReasoningLog';
import { runInSession } from '../../sim/script';
import { useNewSession, useSessionSnapshot } from '../../sim/useSession';
import { Terminal } from '../../terminal/Terminal';
import { TimeControls } from '../../time/TimeControls';
import { RichText } from '../RichText';
import { Celebration } from './Celebration';
import { GoalsChecklist } from './GoalsChecklist';
import { HintPanel } from './HintPanel';
import styles from './Puzzle.module.css';

function initialState(puzzle: PuzzleDef): SimState {
  const state = puzzle.setup();
  const files = editorFiles(puzzle);
  if (files.length === 0) return state;
  return {
    ...state,
    files: { ...state.files, ...Object.fromEntries(files.map((f) => [f.path, f.content])) },
  };
}

/** An editor file's path, or the reasoning log. */
type Tab = string;
const LOG_TAB = '\u0000log';

export interface PuzzleWorkspaceProps {
  puzzle: PuzzleDef;
  /** Called (once per solve) when every goal is met and no rule is broken. */
  onSolved: () => void;
  onContinue: () => void;
}

/** Terminal + editor + diagram + goals + hints, all on one simulation. */
export function PuzzleWorkspace({ puzzle, onSolved, onContinue }: PuzzleWorkspaceProps) {
  const session = useNewSession(
    () => initialState(puzzle),
    puzzle.enabled ? { enabled: puzzle.enabled } : {},
  );
  const snap = useSessionSnapshot(session);
  const [resets, setResets] = useState(0);
  const [celebrated, setCelebrated] = useState(false);
  const editors = useMemo(() => editorFiles(puzzle), [puzzle]);
  const [tab, setTab] = useState<Tab>(editors[0]?.path ?? LOG_TAB);
  const [showControlPlane, setShowControlPlane] = useState(false);
  const tabsId = useId();
  const showDiagram = puzzle.diagram !== false;

  // snap changes whenever the state or history does, so it is the right dependency for the goals.
  const status = useMemo(
    () => evaluatePuzzle(puzzle, { state: snap.state, history: session.history }),
    [puzzle, snap, session],
  );

  useEffect(() => {
    if (puzzle.autoplay !== false) session.play();
  }, [puzzle, session]);

  useEffect(() => {
    if (status.solved) onSolved();
  }, [status.solved, onSolved]);

  const type = useCallback((command: string) => session.suggest(command), [session]);
  const reset = () => {
    session.reset(initialState(puzzle));
    setResets(resets + 1);
    setCelebrated(false);
  };

  return (
    <div className={styles.workspace}>
      <div className={styles.left}>
        <div className={styles.briefPanel}>
          <header className={styles.briefHead}>
            <h2 className={styles.puzzleTitle}>{puzzle.title}</h2>
            <button type="button" className={styles.reset} onClick={reset} title="Start the puzzle again">
              Reset
            </button>
          </header>
          <p className={styles.brief}>
            <RichText text={puzzle.brief} onCommand={type} />
          </p>
          {puzzle.suggestions && puzzle.suggestions.length > 0 && (
            <div className={styles.suggestions} role="group" aria-label="Type this for me">
              {puzzle.suggestions.map((s) => (
                <button key={s} type="button" onClick={() => type(s)} title="Type this into the terminal">
                  <code>{s}</code>
                </button>
              ))}
            </div>
          )}
          {puzzle.actions && puzzle.actions.length > 0 && (
            <div className={styles.actions} role="group" aria-label="Actions">
              {puzzle.actions.map((a) => (
                <button key={a.line} type="button" onClick={() => runInSession(session, a.line)}>
                  {a.label}
                </button>
              ))}
            </div>
          )}
          <GoalsChecklist status={status} />
          <HintPanel key={resets} hints={puzzle.hints} onCommand={type} />
        </div>
        <Terminal session={session} autoFocus className={styles.terminal} />
      </div>

      <div className={styles.right}>
        {showDiagram && (
          <>
            <div className={styles.toolbar}>
              <TimeControls session={session} />
              {puzzle.controlPlane && (
                <label className={styles.toggle}>
                  <input
                    type="checkbox"
                    name="control-plane"
                    checked={showControlPlane}
                    onChange={(e) => setShowControlPlane(e.target.checked)}
                  />
                  Control plane
                </label>
              )}
            </div>
            {puzzle.docker ? (
              <DockerDiagram
                state={snap.state}
                host={puzzle.docker.host}
                {...(puzzle.docker.registry ? { registry: puzzle.docker.registry } : {})}
                className={styles.diagram}
              />
            ) : (
              <ClusterDiagram
                state={snap.state}
                className={styles.diagram}
                overlay={showControlPlane ? <ControlPlaneLayer flow={snap.lastFlow} /> : undefined}
              />
            )}
          </>
        )}
        <div className={showDiagram ? styles.bottom : styles.bottomFull}>
          <div className={styles.tabs} role="tablist" aria-label="Workspace panels">
            {editors.map((f, i) => (
              <button
                key={f.path}
                type="button"
                role="tab"
                id={`${tabsId}-editor-${i}`}
                aria-selected={tab === f.path}
                aria-controls={`${tabsId}-editor-${i}-panel`}
                onClick={() => setTab(f.path)}
              >
                {f.path}
              </button>
            ))}
            <button
              type="button"
              role="tab"
              id={`${tabsId}-log`}
              aria-selected={tab === LOG_TAB}
              aria-controls={`${tabsId}-log-panel`}
              onClick={() => setTab(LOG_TAB)}
            >
              Reasoning log
            </button>
          </div>
          {editors.map((f, i) => (
            <div
              key={f.path}
              role="tabpanel"
              id={`${tabsId}-editor-${i}-panel`}
              aria-labelledby={`${tabsId}-editor-${i}`}
              hidden={tab !== f.path}
              className={styles.panel}
            >
              <YamlEditor
                key={resets}
                fileName={f.path}
                kind={f.kind}
                initialText={f.content}
                onApply={(text) => session.applyFile(f.path, text)}
                onChange={(text) => session.writeFile(f.path, text)}
              />
            </div>
          ))}
          <div
            role="tabpanel"
            id={`${tabsId}-log-panel`}
            aria-labelledby={`${tabsId}-log`}
            hidden={tab !== LOG_TAB}
            className={styles.panel}
          >
            <ReasoningLog
              log={snap.state.log}
              startTime={0}
              groups={puzzle.docker ? ['docker'] : ['api', 'scheduler', 'controllers', 'kubelet']}
              {...(puzzle.docker ? { title: 'What Docker is doing' } : {})}
            />
          </div>
        </div>
      </div>

      {status.solved && !celebrated && (
        <Celebration win={puzzle.win} onContinue={onContinue} onStay={() => setCelebrated(true)} />
      )}
    </div>
  );
}
