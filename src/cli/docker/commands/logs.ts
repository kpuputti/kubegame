// docker logs

import { findContainer } from '../../../sim/docker/containers';
import { toRfc3339 } from '../../../sim/time';
import { bool, str } from '../../flags';
import { notSupported } from '../../types';
import { argCountError, daemonError, DockerError, parse, type Dctx } from '../context';

export function logs(ctx: Dctx, words: string[]): number {
  const { flags, args } = parse(
    words,
    [
      { name: 'follow', short: 'f', type: 'bool' },
      { name: 'tail', short: 'n', type: 'string' },
      { name: 'timestamps', short: 't', type: 'bool' },
      { name: 'since', type: 'string', unsupported: true },
      { name: 'until', type: 'string', unsupported: true },
      { name: 'details', type: 'bool', unsupported: true },
    ],
    'logs',
  );
  if (args.length !== 1) throw argCountError('logs', '1 argument');
  const c = findContainer(ctx.docker, args[0]!);
  if (!c) throw daemonError(`No such container: ${args[0]}`);
  let lines = c.logs;
  const tail = str(flags, 'tail');
  if (tail !== undefined && tail !== 'all') {
    const n = Number(tail);
    if (!Number.isInteger(n)) throw new DockerError(`invalid value for "tail": ${tail}`);
    if (n >= 0) lines = lines.slice(Math.max(0, lines.length - n));
  }
  const ts = bool(flags, 'timestamps');
  // Group consecutive lines of the same stream into one chunk.
  let cur: { stream: 'out' | 'err'; text: string[] } | undefined;
  const flush = () => {
    if (!cur) return;
    if (cur.stream === 'out') ctx.out(cur.text.join('\n'));
    else ctx.err(cur.text.join('\n'));
  };
  for (const l of lines) {
    const text = ts ? `${toRfc3339(l.time).replace(/Z$/, '.000000000Z')} ${l.text}` : l.text;
    if (cur && cur.stream === l.stream) cur.text.push(text);
    else {
      flush();
      cur = { stream: l.stream, text: [text] };
    }
  }
  flush();
  if (bool(flags, 'follow') && c.state === 'running') {
    ctx.err(`${notSupported('following logs (-f)')} Showing the logs so far.`);
  }
  return 0;
}
