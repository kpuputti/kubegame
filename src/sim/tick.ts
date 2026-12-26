// The tick loop. One tick = one second of sim time. Components run in a
// fixed order so every run is reproducible.

import { runDeploymentController } from './controllers/deployment';
import { runEndpointsController } from './controllers/endpoints';
import { runGarbageCollector } from './controllers/garbageCollector';
import { runKubelets } from './controllers/kubelet';
import { runNodeLifecycle } from './controllers/nodeLifecycle';
import { runReplicaSetController } from './controllers/replicaset';
import { runScheduler } from './controllers/scheduler';
import { tickDocker } from './docker/engine';
import type { SimEvent, SimState } from './types';

export interface TickResult {
  state: SimState;
  /** Reasoning-log entries produced during this tick. */
  events: SimEvent[];
}

/** Advance the simulation by one second. Pure: the input state is not modified. */
export function tick(prev: SimState): TickResult {
  const state = structuredClone(prev);
  state.tick += 1;
  state.time += 1;
  runScheduler(state);
  runDeploymentController(state);
  runReplicaSetController(state);
  runEndpointsController(state);
  runGarbageCollector(state);
  runKubelets(state);
  runNodeLifecycle(state);
  if (state.docker) tickDocker(state);
  return { state, events: eventsOfTick(state, state.tick) };
}

/** Log entries from the given tick (they are always at the end of the log). */
export function eventsOfTick(state: SimState, tickNo: number): SimEvent[] {
  let i = state.log.length;
  while (i > 0 && state.log[i - 1]!.tick === tickNo) i--;
  return state.log.slice(i);
}

/** Run `n` ticks and collect all events. */
export function advance(state: SimState, n: number): TickResult {
  let s = state;
  const events: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    const r = tick(s);
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events };
}

/** Tick until `done(state)` is true or `maxTicks` pass. */
export function advanceUntil(
  state: SimState,
  done: (s: SimState) => boolean,
  maxTicks = 600,
): TickResult & { reached: boolean } {
  let s = state;
  const events: SimEvent[] = [];
  for (let i = 0; i < maxTicks; i++) {
    if (done(s)) return { state: s, events, reached: true };
    const r = tick(s);
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events, reached: done(s) };
}
