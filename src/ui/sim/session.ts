// One running simulation for a page: the sim state, the clock (play /
// pause / step / speed), the terminal transcript and the latest API calls.
// Framework-free so it can be unit tested; React reads it through
// useSyncExternalStore (see useSession.ts).

import { runCommand } from '../../cli/run';
import type { ApiCall, CommandContext, OutputChunk } from '../../cli/types';
import { tick } from '../../sim/tick';
import type { SimState } from '../../sim/types';

export interface TerminalEntry {
  id: number;
  command: string;
  output: OutputChunk[];
  exitCode: number;
  /** Sim tick when the command ran. */
  tick: number;
}

/** API calls of one command, for the control plane animation. */
export interface ApiFlow {
  id: number;
  command: string;
  calls: ApiCall[];
}

export interface SessionSnapshot {
  state: SimState;
  playing: boolean;
  /** Sim seconds per real second while playing. */
  speed: number;
  entries: TerminalEntry[];
  lastFlow?: ApiFlow;
}

export interface Clock {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

const browserClock: Clock = {
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: (h) => globalThis.clearInterval(h as ReturnType<typeof setInterval>),
};

export const SPEEDS = [0.5, 1, 2, 4, 8] as const;
const MAX_ENTRIES = 300;

export interface SessionOptions {
  enabled?: CommandContext['enabled'];
  clock?: Clock;
  speed?: number;
}

/** A command the session ran, for puzzle rules ("no manual pod deletes"). */
export interface CommandRecord {
  command: string;
  exitCode: number;
  calls: ApiCall[];
  tick: number;
  /** What the command printed (stdout and stderr), as the learner saw it. */
  output: string;
}

export class SimSession {
  private snapshot: SessionSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly suggestListeners = new Set<(text: string) => void>();
  private readonly clock: Clock;
  private timer: unknown;
  private nextId = 1;
  readonly enabled: CommandContext['enabled'];
  readonly history: CommandRecord[] = [];

  constructor(initial: SimState, options: SessionOptions = {}) {
    this.clock = options.clock ?? browserClock;
    this.enabled = options.enabled;
    this.snapshot = { state: initial, playing: false, speed: options.speed ?? 1, entries: [] };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): SessionSnapshot => this.snapshot;

  get state(): SimState {
    return this.snapshot.state;
  }

  private update(patch: Partial<SessionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of this.listeners) l();
  }

  /** Run one terminal line against the sim. */
  run(line: string): TerminalEntry {
    const r = runCommand(line, { state: this.state, ...(this.enabled ? { enabled: this.enabled } : {}) });
    const entry: TerminalEntry = {
      id: this.nextId++,
      command: line,
      output: r.output,
      exitCode: r.exitCode,
      tick: this.state.tick,
    };
    this.history.push({
      command: line,
      exitCode: r.exitCode,
      calls: r.apiCalls,
      tick: this.state.tick,
      output: r.output.map((o) => o.text).join('\n'),
    });
    const entries = r.clear ? [] : [...this.snapshot.entries, entry].slice(-MAX_ENTRIES);
    const patch: Partial<SessionSnapshot> = { state: r.state, entries };
    if (r.apiCalls.length) patch.lastFlow = { id: entry.id, command: line, calls: r.apiCalls };
    this.update(patch);
    return entry;
  }

  /** Save editor text as a workspace file and `kubectl apply -f` it. */
  applyFile(path: string, text: string): TerminalEntry {
    this.writeFile(path, text);
    return this.run(`kubectl apply -f ${path}`);
  }

  writeFile(path: string, text: string): void {
    const state = { ...this.state, files: { ...this.state.files, [path]: text } };
    this.update({ state });
  }

  /** Change the cluster outside kubectl (fault injection: kill a node, crash a container). */
  mutate(change: (draft: SimState) => void): void {
    const draft = structuredClone(this.state);
    change(draft);
    this.update({ state: draft });
  }

  /** Advance the cluster by one sim second. */
  step(): void {
    this.update({ state: tick(this.state).state });
  }

  play(): void {
    if (this.snapshot.playing) return;
    this.startTimer(this.snapshot.speed);
    this.update({ playing: true });
  }

  pause(): void {
    if (!this.snapshot.playing) return;
    this.stopTimer();
    this.update({ playing: false });
  }

  togglePlay(): void {
    if (this.snapshot.playing) this.pause();
    else this.play();
  }

  setSpeed(speed: number): void {
    if (this.snapshot.playing) {
      this.stopTimer();
      this.startTimer(speed);
    }
    this.update({ speed });
  }

  /** Ctrl+C at the prompt: show the abandoned line, run nothing. */
  cancelLine(line: string): void {
    const entry: TerminalEntry = {
      id: this.nextId++,
      command: `${line}^C`,
      output: [],
      exitCode: 130,
      tick: this.state.tick,
    };
    this.update({ entries: [...this.snapshot.entries, entry].slice(-MAX_ENTRIES) });
  }

  /** Ctrl+L: clear the screen without running anything. */
  clearScreen(): void {
    this.update({ entries: [] });
  }

  /** Commands typed so far (oldest first), for ↑/↓ history. */
  commandHistory(): string[] {
    return this.history.map((h) => h.command);
  }

  /** Offer a command to the terminal (hint buttons): it is typed in, not run. */
  suggest(text: string): void {
    for (const l of this.suggestListeners) l(text);
  }

  /** The terminal listens for suggested commands. */
  onSuggest = (listener: (text: string) => void): (() => void) => {
    this.suggestListeners.add(listener);
    return () => this.suggestListeners.delete(listener);
  };

  /** Replace the whole sim state (puzzle reset). Keeps the clock setting. */
  reset(state: SimState): void {
    this.history.length = 0;
    this.update({ state, entries: [], lastFlow: undefined });
  }

  /** Stop the clock; call when the page unmounts. (Listeners stay: React may remount in StrictMode.) */
  dispose(): void {
    this.pause();
  }

  private startTimer(speed: number): void {
    // Faster speeds take smaller real steps rather than several ticks at once, so animations stay smooth.
    this.timer = this.clock.setInterval(() => this.step(), 1000 / speed);
  }

  private stopTimer(): void {
    if (this.timer !== undefined) this.clock.clearInterval(this.timer);
    this.timer = undefined;
  }
}
