import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { evaluatePuzzle } from '../../../lessons/puzzle';
import type { PuzzleDef } from '../../../lessons/types';
import type { SimState } from '../../../sim/types';
import { ControlPlaneLayer } from '../../controlplane/ControlPlaneLayer';
import { ClusterDiagram } from '../../diagram/ClusterDiagram';
import { YamlEditor } from '../../editor/YamlEditor';
import { ReasoningLog } from '../../log/ReasoningLog';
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
  if (!puzzle.editor) return state;
  return { ...state, files: { ...state.files, [puzzle.editor.path]: puzzle.editor.content } };
}

type Tab = 'editor' | 'log';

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
  const [tab, setTab] = useState<Tab>(puzzle.editor ? 'editor' : 'log');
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
  const editor = puzzle.editor;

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
            <ClusterDiagram
              state={snap.state}
              className={styles.diagram}
              overlay={showControlPlane ? <ControlPlaneLayer flow={snap.lastFlow} /> : undefined}
            />
          </>
        )}
        <div className={showDiagram ? styles.bottom : styles.bottomFull}>
          <div className={styles.tabs} role="tablist" aria-label="Workspace panels">
            {editor && (
              <button
                type="button"
                role="tab"
                id={`${tabsId}-editor`}
                aria-selected={tab === 'editor'}
                aria-controls={`${tabsId}-editor-panel`}
                onClick={() => setTab('editor')}
              >
                {editor.path}
              </button>
            )}
            <button
              type="button"
              role="tab"
              id={`${tabsId}-log`}
              aria-selected={tab === 'log'}
              aria-controls={`${tabsId}-log-panel`}
              onClick={() => setTab('log')}
            >
              Reasoning log
            </button>
          </div>
          {editor && (
            <div
              role="tabpanel"
              id={`${tabsId}-editor-panel`}
              aria-labelledby={`${tabsId}-editor`}
              hidden={tab !== 'editor'}
              className={styles.panel}
            >
              <YamlEditor
                key={resets}
                fileName={editor.path}
                initialText={editor.content}
                onApply={(text) => session.applyFile(editor.path, text)}
                onChange={(text) => session.writeFile(editor.path, text)}
              />
            </div>
          )}
          <div
            role="tabpanel"
            id={`${tabsId}-log-panel`}
            aria-labelledby={`${tabsId}-log`}
            hidden={tab !== 'log'}
            className={styles.panel}
          >
            <ReasoningLog log={snap.state.log} startTime={0} />
          </div>
        </div>
      </div>

      {status.solved && !celebrated && (
        <Celebration onContinue={onContinue} onStay={() => setCelebrated(true)} />
      )}
    </div>
  );
}
