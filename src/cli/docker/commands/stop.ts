// docker stop: SIGTERM, then SIGKILL after the timeout (default 10s).

import { findContainer, stopContainer } from '../../../sim/docker/containers';
import { int } from '../../flags';
import { argCountError, parse, type Dctx } from '../context';

export function stop(ctx: Dctx, words: string[]): number {
  const { flags, args } = parse(
    words,
    [
      { name: 'timeout', short: 't', type: 'int' },
      { name: 'time', type: 'int' },
      { name: 'signal', short: 's', type: 'string', unsupported: true },
    ],
    'stop',
  );
  if (args.length === 0) throw argCountError('stop', 'at least 1 argument');
  const timeout = int(flags, 'timeout') ?? int(flags, 'time') ?? 10;
  let exitCode = 0;
  const results: { typed: string; id?: string }[] = [];
  for (const typed of args) {
    const c = findContainer(ctx.docker, typed);
    if (!c) {
      results.push({ typed });
      continue;
    }
    stopContainer(ctx.state, c, timeout < 0 ? 10 : timeout);
    results.push({ typed, id: c.id });
  }
  // Wait (sim time passes) until every container that ignored SIGTERM has been killed.
  const stillRunning = () =>
    results.some((r) => r.id && ctx.docker.containers.find((c) => c.id === r.id)?.state === 'running');
  for (let i = 0; i <= timeout && stillRunning(); i++) ctx.advance();
  for (const r of results) {
    if (r.id) ctx.out(r.typed);
    else {
      ctx.err(`Error response from daemon: No such container: ${r.typed}`);
      exitCode = 1;
    }
  }
  return exitCode;
}
