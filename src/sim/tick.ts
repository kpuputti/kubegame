// The tick loop. One tick = one second of sim time. Components run in a
// fixed order so every run is reproducible.

import { runDeploymentController } from './controllers/deployment';
import { runEndpointsController } from './controllers/endpoints';
import { runGarbageCollector } from './controllers/garbageCollector';
import { acknowledgeNewPods, runKubelets } from './controllers/kubelet';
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
  // Real controllers react to each other within milliseconds, so one tick
  // carries a change all the way through: Deployment -> ReplicaSet -> Pods ->
  // scheduler -> kubelet -> endpoints, then the workload controllers run once
  // more so their status reflects what happened during the tick.
  runGarbageCollector(state);
  runDeploymentController(state);
  runReplicaSetController(state);
  runGarbageCollector(state);
  runScheduler(state);
  runKubelets(state);
  runNodeLifecycle(state);
  runEndpointsController(state);
  runReplicaSetController(state);
  runDeploymentController(state);
  if (state.docker) tickDocker(state);
  return { state, events: eventsOfTick(state, state.tick) };
}

/**
 * Let the API-side controllers react to a write without advancing the clock.
 * Real controllers (Deployment, ReplicaSet, garbage collector, scheduler,
 * endpoints) react within milliseconds, before a learner's next command;
 * kubelets take real seconds, so they only report new pods as
 * ContainerCreating here and do the real work on ticks. Mutates `state`
 * (call it on a draft). Returns the reasoning-log entries it produced.
 */
export function settleControllers(state: SimState): SimEvent[] {
  const before = state.log.length;
  // Two passes: a Deployment that may only scale its new ReplicaSet up once
  // the old one has scaled down (maxSurge 0) does so in the second pass, as
  // the real controller does milliseconds later.
  for (let pass = 0; pass < 2; pass++) {
    runGarbageCollector(state);
    runDeploymentController(state);
    runReplicaSetController(state);
    runGarbageCollector(state);
    runScheduler(state);
    acknowledgeNewPods(state);
    runEndpointsController(state);
    runReplicaSetController(state);
    runDeploymentController(state);
  }
  // The log is capped, so count from the end.
  const added = Math.max(0, state.log.length - before);
  return added ? state.log.slice(-added) : [];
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
