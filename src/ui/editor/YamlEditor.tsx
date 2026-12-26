import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { useEffect, useMemo, useRef, useState } from 'react';
import { diagnoseManifest } from '../../sim/api/diagnostics';
import { editorExtensions } from './editorSetup';
import styles from './YamlEditor.module.css';

export interface YamlEditorProps {
  /** Workspace path the manifest is saved to (shown, and used by `kubectl apply -f`). */
  fileName: string;
  initialText: string;
  /** Called with the current text when the learner presses Apply (or Ctrl/Cmd+Enter). */
  onApply: (text: string) => void;
  /** Called on every edit (e.g. to save the file into the workspace). */
  onChange?: (text: string) => void;
  className?: string;
}

/** CodeMirror YAML editor with live validation and an Apply button. */
export function YamlEditor({ fileName, initialText, onApply, onChange, className }: YamlEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [text, setText] = useState(initialText);
  const callbacks = useRef({ onApply, onChange });

  useEffect(() => {
    callbacks.current = { onApply, onChange };
  }, [onApply, onChange]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: initialText,
        extensions: editorExtensions(
          (t) => {
            setText(t);
            callbacks.current.onChange?.(t);
          },
          [
            keymap.of([
              {
                key: 'Mod-Enter',
                run: (v) => {
                  callbacks.current.onApply(v.state.doc.toString());
                  return true;
                },
              },
            ]),
          ],
        ),
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // The editor owns its document after mount; a new initialText needs a new key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const problems = useMemo(() => diagnoseManifest(text), [text]);
  const errors = problems.filter((p) => p.severity === 'error').length;
  const warnings = problems.length - errors;

  return (
    <section
      className={[styles.editor, className].filter(Boolean).join(' ')}
      aria-label={`Editor: ${fileName}`}
    >
      <div className={styles.toolbar}>
        <span className={styles.file}>{fileName}</span>
        <span className={styles.status} role="status">
          {errors > 0 ? (
            <span className={styles.err}>
              {errors} problem{errors === 1 ? '' : 's'}
            </span>
          ) : warnings > 0 ? (
            <span className={styles.warn}>
              {warnings} warning{warnings === 1 ? '' : 's'}
            </span>
          ) : (
            <span className={styles.ok}>Looks valid</span>
          )}
        </span>
        <button
          type="button"
          className={styles.apply}
          onClick={() => onApply(viewRef.current?.state.doc.toString() ?? text)}
          title="kubectl apply -f (Ctrl/Cmd+Enter)"
        >
          Apply
        </button>
      </div>
      <div ref={hostRef} className={styles.host} />
    </section>
  );
}
