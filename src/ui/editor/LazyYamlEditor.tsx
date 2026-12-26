import { lazy, Suspense } from 'react';
import type { YamlEditorProps } from './YamlEditor';
import styles from './YamlEditor.module.css';

// CodeMirror is the biggest dependency, and only puzzles and fix-the-YAML
// questions need it, so it loads on first use instead of with the lesson page.
const YamlEditor = lazy(() => import('./YamlEditor').then((m) => ({ default: m.YamlEditor })));

/** The YAML editor, loaded on demand, with a same-sized placeholder while it loads. */
export function LazyYamlEditor(props: YamlEditorProps) {
  return (
    <Suspense
      fallback={
        <section
          className={[styles.editor, props.className].filter(Boolean).join(' ')}
          aria-label={`Editor: ${props.fileName}`}
          aria-busy="true"
        >
          <div className={styles.toolbar}>
            <span className={styles.file}>{props.fileName}</span>
            <span className={styles.status}>Loading the editor…</span>
          </div>
          <div className={styles.host} />
        </section>
      }
    >
      <YamlEditor {...props} />
    </Suspense>
  );
}
