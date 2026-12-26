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
  /** Called with the current text when the learner presses Apply (or Ctrl/Cmd+Enter). Manifests only. */
  onApply?: (text: string) => void;
  /** A Kubernetes manifest (YAML, lint, Apply) or a plain file such as a Dockerfile (saved as you type). */
  kind?: 'manifest' | 'file';
  /** Called on every edit (e.g. to save the file into the workspace). */
  onChange?: (text: string) => void;
  className?: string;
}

/** CodeMirror editor: manifests get live validation and an Apply button; other files save as you type. */
export function YamlEditor({
  fileName,
  initialText,
  onApply,
  onChange,
  kind = 'manifest',
  className,
}: YamlEditorProps) {
  const manifest = kind === 'manifest';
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
                  if (!manifest) return false;
                  callbacks.current.onApply?.(v.state.doc.toString());
                  return true;
                },
              },
            ]),
          ],
          { manifest, label: manifest ? 'Manifest editor' : `Editor for ${fileName}` },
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

  const problems = useMemo(() => (manifest ? diagnoseManifest(text) : []), [manifest, text]);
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
          {!manifest ? (
            <span className={styles.saved}>Saved in the workspace as you type</span>
          ) : errors > 0 ? (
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
        {manifest && (
          <button
            type="button"
            className={styles.apply}
            onClick={() => onApply?.(viewRef.current?.state.doc.toString() ?? text)}
            title="kubectl apply -f (Ctrl/Cmd+Enter)"
          >
            Apply
          </button>
        )}
      </div>
      <div ref={hostRef} className={styles.host} />
    </section>
  );
}
