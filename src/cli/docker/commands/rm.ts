// docker rm

import { findContainer, removeContainer } from '../../../sim/docker/containers';
import { bool } from '../../flags';
import { argCountError, parse, type Dctx } from '../context';

export function rm(ctx: Dctx, words: string[]): number {
  const { flags, args } = parse(
    words,
    [
      { name: 'force', short: 'f', type: 'bool' },
      { name: 'volumes', short: 'v', type: 'bool' },
      { name: 'link', short: 'l', type: 'bool', unsupported: true },
    ],
    'rm',
  );
  if (args.length === 0) throw argCountError('rm', 'at least 1 argument');
  let exitCode = 0;
  for (const typed of args) {
    const c = findContainer(ctx.docker, typed);
    if (!c) {
      ctx.err(`Error response from daemon: No such container: ${typed}`);
      exitCode = 1;
      continue;
    }
    const r = removeContainer(ctx.state, c, bool(flags, 'force'), typed);
    if (r.ok) ctx.out(typed);
    else {
      ctx.err(`Error response from daemon: ${r.error}`);
      exitCode = 1;
    }
  }
  return exitCode;
}
