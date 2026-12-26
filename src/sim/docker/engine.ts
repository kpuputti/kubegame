// Simulated Docker Engine: container lifecycle over sim time.

import type { SimState } from '../types';

/** Advance docker containers by one tick: running containers exit when their behaviour says so. */
export function tickDocker(state: SimState): void {
  const docker = state.docker;
  if (!docker) return;
  for (const c of docker.containers) {
    if (c.state !== 'running' || c.startedAt === undefined) continue;
    const exitAfter = c.behaviour.exitAfterSeconds;
    if (exitAfter !== undefined && state.time - c.startedAt >= exitAfter) {
      c.logs.push(...(c.behaviour.exitLogs ?? []));
      c.state = 'exited';
      c.exitCode = c.behaviour.exitCode ?? 0;
      c.finishedAt = state.time;
    }
  }
}
