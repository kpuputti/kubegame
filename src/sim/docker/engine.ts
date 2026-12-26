// Simulated Docker Engine: container lifecycle over sim time.

import type { SimState } from '../types';
import { exitContainer } from './containers';

/**
 * Advance docker containers by one tick: ignored SIGTERMs turn into SIGKILL
 * (exit 137) when the stop timeout runs out, and processes exit when their
 * behaviour says so.
 */
export function tickDocker(state: SimState): void {
  const docker = state.docker;
  if (!docker) return;
  for (const c of [...docker.containers]) {
    if (c.state !== 'running' || c.startedAt === undefined) continue;
    if (c.killAt !== undefined && state.time >= c.killAt) {
      exitContainer(state, c, 137);
      continue;
    }
    const exitAfter = c.behaviour.exitAfterSeconds;
    if (exitAfter !== undefined && Number.isFinite(exitAfter) && state.time - c.startedAt >= exitAfter) {
      exitContainer(state, c, c.behaviour.exitCode ?? 0, c.behaviour.exitLogs);
    }
  }
}
