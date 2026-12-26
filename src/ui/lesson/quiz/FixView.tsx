import { useState } from 'react';
import { RichText } from '../RichText';
import { applyFix } from '../../../lessons/scenario';
import type { FixQuestion } from '../../../lessons/types';
import { LazyYamlEditor as YamlEditor } from '../../editor/LazyYamlEditor';
import styles from './Quiz.module.css';

/** Fix the YAML or command. Checked by applying it in a fresh sim, never by comparing text. */
export function FixView({
  question,
  answered,
  onAnswer,
}: {
  question: FixQuestion;
  answered?: { text?: string | undefined; correct: boolean } | undefined;
  onAnswer: (text: string, correct: boolean) => void;
}) {
  const [command, setCommand] = useState(answered?.text ?? question.initial);
  const [result, setResult] = useState<{ ok: boolean; output: string } | undefined>(() =>
    answered?.text !== undefined ? applyFix(question, answered.text) : undefined,
  );

  const submit = (text: string) => {
    if (answered) return;
    const r = applyFix(question, text);
    setResult(r);
    onAnswer(text, r.ok);
  };

  return (
    <div className={styles.fix}>
      {question.mode === 'yaml' ? (
        <div className={styles.fixEditor}>
          <YamlEditor
            fileName={question.file ?? 'fix.yaml'}
            initialText={answered?.text ?? question.initial}
            onApply={submit}
          />
        </div>
      ) : (
        <form
          className={styles.fixCommand}
          onSubmit={(e) => {
            e.preventDefault();
            submit(command);
          }}
        >
          <label className={styles.fixPrompt}>
            <span aria-hidden="true">$</span>
            <span className="visually-hidden">Command</span>
            <input
              name="fix-command"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              readOnly={answered !== undefined}
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
            />
          </label>
          {!answered && (
            <button type="submit" className={styles.primary}>
              Run and check
            </button>
          )}
        </form>
      )}
      {question.mode === 'yaml' && !answered && (
        <p className={styles.fixHint}>Edit the manifest, then press Apply.</p>
      )}
      {result && (
        <div className={result.ok ? styles.fixRight : styles.fixWrong} role="status">
          {result.output && <pre className={styles.fixOutput}>{result.output}</pre>}
          <p>
            <strong>{result.ok ? 'That works. ' : 'Not quite. '}</strong>
            <RichText text={question.explanation} />
          </p>
          {!result.ok && (
            <>
              <p>One fix that works:</p>
              <pre className={styles.fixOutput}>{question.reference}</pre>
            </>
          )}
        </div>
      )}
    </div>
  );
}
