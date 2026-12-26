import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { commonPrefix, complete } from '../../cli/complete';
import type { SimSession, TerminalEntry } from '../sim/session';
import { useSessionSnapshot } from '../sim/useSession';
import { OutputLines } from './OutputLines';
import styles from './Terminal.module.css';

export interface TerminalProps {
  session: SimSession;
  /** Shown before the prompt symbol. */
  cwd?: string;
  autoFocus?: boolean;
  className?: string;
}

/** Real-time delay per tick when replaying the output of a command that waited (e.g. `rollout status`). */
const REVEAL_MS_PER_TICK = 90;
const REVEAL_MAX_MS = 2500;
const TYPE_MS_PER_CHAR = 18;

function maxTick(e: TerminalEntry): number {
  return e.output.reduce((m, c) => Math.max(m, c.atTick ?? 0), 0);
}

export function Terminal({ session, cwd = '~/workspace', autoFocus = false, className }: TerminalProps) {
  const snap = useSessionSnapshot(session);
  const [input, setInput] = useState('');
  const [candidates, setCandidates] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [reveal, setReveal] = useState<{ id: number; tick: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const typingRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const revealTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  // Lines entered while a slow command's output is still playing: run in order afterwards (type-ahead).
  const typeAhead = useRef<string[]>([]);
  // After Escape, the next Tab leaves the terminal instead of completing (no keyboard trap).
  const tabLeaves = useRef(false);
  const inputId = useId();
  const helpId = useId();

  // Keep the prompt in view.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [snap.entries, reveal, candidates]);

  // Hint buttons: type the suggested command into the prompt.
  useEffect(
    () =>
      session.onSuggest((text) => {
        clearInterval(typingRef.current);
        setCandidates([]);
        setInput('');
        inputRef.current?.focus();
        let i = 0;
        typingRef.current = setInterval(() => {
          i++;
          setInput(text.slice(0, i));
          if (i >= text.length) clearInterval(typingRef.current);
        }, TYPE_MS_PER_CHAR);
      }),
    [session],
  );

  useEffect(
    () => () => {
      clearInterval(typingRef.current);
      clearInterval(revealTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  // Replay output of commands that advanced the clock (e.g. `rollout status`), so waiting feels like waiting.
  const startReveal = useCallback((entry: TerminalEntry) => {
    clearInterval(revealTimer.current);
    const ticks = maxTick(entry);
    if (ticks === 0) {
      setReveal(null);
      return;
    }
    let tick = 0;
    setReveal({ id: entry.id, tick });
    revealTimer.current = setInterval(
      () => {
        tick++;
        if (tick >= ticks) {
          clearInterval(revealTimer.current);
          setReveal(null);
        } else setReveal({ id: entry.id, tick });
      },
      Math.min(REVEAL_MS_PER_TICK, REVEAL_MAX_MS / ticks),
    );
  }, []);

  const runLine = useCallback(
    (line: string) => {
      clearInterval(typingRef.current);
      setCandidates([]);
      setHistoryIndex(null);
      startReveal(session.run(line));
    },
    [session, startReveal],
  );

  // Type-ahead: once the output has finished playing, run the next queued line.
  useEffect(() => {
    if (reveal !== null) return;
    const next = typeAhead.current.shift();
    if (next !== undefined) runLine(next);
    // snap.entries: a queued line that finished at once (no output to play) still triggers the next one.
  }, [reveal, runLine, snap.entries]);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const history = session.commandHistory();
    const leaving = tabLeaves.current;
    tabLeaves.current = false;
    if (e.key === 'Tab' && (leaving || input === '' || e.shiftKey)) {
      // Let the browser move focus: on an empty line, after Escape, or with Shift+Tab.
      setCandidates([]);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const line = input;
      setInput('');
      if (reveal) {
        clearInterval(typingRef.current);
        setHistoryIndex(null);
        typeAhead.current.push(line);
        return;
      }
      runLine(line);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const { start, candidates: found } = complete(input, {
        state: session.state,
        ...(session.enabled ? { enabled: session.enabled } : {}),
      });
      if (found.length === 0) return;
      if (found.length === 1) {
        const word = found[0]!;
        setInput(input.slice(0, start) + word + (word.endsWith('/') ? '' : ' '));
        setCandidates([]);
        return;
      }
      const prefix = commonPrefix(found);
      const typed = input.slice(start);
      if (prefix.length > typed.length) {
        setInput(input.slice(0, start) + prefix);
        setCandidates([]);
      } else setCandidates(found);
    } else if (e.key === 'ArrowUp') {
      if (!history.length) return;
      e.preventDefault();
      const idx = historyIndex === null ? history.length - 1 : Math.max(0, historyIndex - 1);
      if (historyIndex === null) setDraft(input);
      setHistoryIndex(idx);
      setInput(history[idx]!);
    } else if (e.key === 'ArrowDown') {
      if (historyIndex === null) return;
      e.preventDefault();
      if (historyIndex >= history.length - 1) {
        setHistoryIndex(null);
        setInput(draft);
      } else {
        setHistoryIndex(historyIndex + 1);
        setInput(history[historyIndex + 1]!);
      }
    } else if (e.key === 'c' && e.ctrlKey) {
      // Only cancel when nothing is selected; otherwise let the browser copy.
      if (window.getSelection()?.toString()) return;
      e.preventDefault();
      clearInterval(typingRef.current);
      session.cancelLine(input);
      setInput('');
      setCandidates([]);
      setHistoryIndex(null);
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault();
      session.clearScreen();
    } else if (e.key === 'Escape') {
      setCandidates([]);
      tabLeaves.current = true;
    }
  };

  // Pasting several lines runs each complete line, like a real shell.
  const onPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!text.includes('\n')) return;
    e.preventDefault();
    const lines = (input + text).split(/\r?\n/);
    const rest = lines.pop() ?? '';
    for (const line of lines) runLine(line);
    setInput(rest);
  };

  // Clicking the terminal focuses the prompt, unless the learner is selecting text to copy.
  const focusPrompt = () => {
    if (window.getSelection()?.toString()) return;
    inputRef.current?.focus({ preventScroll: true });
  };

  return (
    <section className={[styles.terminal, className].filter(Boolean).join(' ')} aria-label="Terminal">
      {/* Clicks only move focus to the input, which is itself keyboard reachable. */}
      <div className={styles.scroll} ref={scrollRef} onClick={focusPrompt}>
        <div role="log" aria-live="polite" aria-label="Terminal output">
          {snap.entries.map((e) => (
            <div key={e.id} className={styles.entry}>
              <div className={styles.echo}>
                <span className={styles.cwd}>{cwd}</span>
                <span className={styles.symbol}>$</span>
                <span className={styles.command}>{e.command}</span>
              </div>
              <OutputLines chunks={e.output} upToTick={reveal?.id === e.id ? reveal.tick : undefined} />
            </div>
          ))}
        </div>
        {candidates.length > 0 && (
          <div className={styles.candidates} aria-label="Completions">
            {candidates.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
        )}
        <div className={styles.prompt}>
          <label htmlFor={inputId} className={styles.cwd}>
            {cwd}
          </label>
          <span className={styles.symbol} aria-hidden="true">
            $
          </span>
          <input
            id={inputId}
            name="command"
            ref={inputRef}
            className={styles.input}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setCandidates([]);
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            aria-label="Terminal input"
            aria-describedby={helpId}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
        </div>
        <p id={helpId} className="visually-hidden">
          Type a command and press Enter. Tab completes, up and down arrows browse history, Control C cancels
          the line, Control L clears the screen. To leave the terminal, press Escape and then Tab.
        </p>
      </div>
    </section>
  );
}
