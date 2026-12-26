// Shared types for the simulated command line (kubectl, docker, shell builtins).

import type { SimEvent, SimState } from '../sim/types';

export type Stream = 'out' | 'err';

export interface OutputChunk {
  stream: Stream;
  text: string;
  /** Tick offset (from the start of the command) when this line appears; for progressive output. */
  atTick?: number;
}

/** One step of the API request flow, for the control plane animation. */
export interface ApiCall {
  verb: 'get' | 'list' | 'create' | 'update' | 'patch' | 'delete';
  kind: string;
  name?: string;
  namespace?: string;
}

export interface CommandResult {
  /** State after the command (may have advanced ticks, e.g. `rollout status`). */
  state: SimState;
  output: OutputChunk[];
  exitCode: number;
  /** Reasoning-log entries the command produced (API writes, ticks it advanced). */
  events: SimEvent[];
  /** API requests made, in order (drives the control plane animation). */
  apiCalls: ApiCall[];
  /** Ticks the command advanced the clock by. */
  ticks: number;
  /** Set by the `clear` builtin. */
  clear?: boolean;
}

export interface CommandContext {
  state: SimState;
  /** Commands enabled in this lesson ("kubectl", "docker"). Others print a friendly message. */
  enabled?: { kubectl?: boolean; docker?: boolean };
}

/** Helper to build results. */
export class Out {
  readonly chunks: OutputChunk[] = [];
  out(text: string): this {
    this.chunks.push({ stream: 'out', text });
    return this;
  }
  err(text: string): this {
    this.chunks.push({ stream: 'err', text });
    return this;
  }
}

export function result(
  state: SimState,
  out: Out | OutputChunk[],
  exitCode = 0,
  extra: Partial<CommandResult> = {},
): CommandResult {
  return {
    state,
    output: Array.isArray(out) ? out : out.chunks,
    exitCode,
    events: [],
    apiCalls: [],
    ticks: 0,
    ...extra,
  };
}

/** Message shown for commands/flags the simulator doesn't implement. */
export function notSupported(what: string): string {
  return `kubegame: ${what} is not supported in this simulator.`;
}
