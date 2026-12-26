import { useRef, useState } from 'react';
import { useProgressStore } from '../../progress/useProgress';
import styles from './ProgressTools.module.css';

/** Export progress to a JSON file, import it back, or start over. */
export function ProgressTools() {
  const store = useProgressStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | undefined>();
  const [confirmReset, setConfirmReset] = useState(false);

  const exportFile = () => {
    const blob = new Blob([store.export()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kubegame-progress-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage({ ok: true, text: 'Progress exported.' });
  };

  const importFile = async (file: File) => {
    try {
      store.import(await file.text());
      setMessage({ ok: true, text: `Progress imported from ${file.name}.` });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'That file could not be imported.' });
    }
  };

  return (
    <section className={styles.tools} aria-labelledby="progress-tools-title">
      <h2 id="progress-tools-title" className={styles.title}>
        Your progress
      </h2>
      <p className={styles.note}>
        Progress is saved in this browser. Export it to keep a copy or move it to another browser.
      </p>
      <div className={styles.row}>
        <button type="button" onClick={exportFile}>
          Export progress
        </button>
        <button type="button" onClick={() => fileRef.current?.click()}>
          Import progress…
        </button>
        <input
          ref={fileRef}
          type="file"
          name="progress-file"
          accept="application/json,.json"
          className="visually-hidden"
          tabIndex={-1}
          aria-label="Progress file to import"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void importFile(file);
          }}
        />
        {confirmReset ? (
          <span className={styles.confirm}>
            Erase all progress?
            <button
              type="button"
              className={styles.danger}
              onClick={() => {
                store.reset();
                setConfirmReset(false);
                setMessage({ ok: true, text: 'Progress erased.' });
              }}
            >
              Yes, erase
            </button>
            <button type="button" onClick={() => setConfirmReset(false)}>
              Cancel
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirmReset(true)}>
            Start over…
          </button>
        )}
      </div>
      {message && (
        <p className={message.ok ? styles.ok : styles.error} role="status">
          {message.text}
        </p>
      )}
    </section>
  );
}
