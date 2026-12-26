// docker ps

import { shortId } from '../../../sim/docker/hash';
import { parseRef } from '../../../sim/docker/refs';
import type { DockerContainer } from '../../../sim/docker/types';
import { arr, bool } from '../../flags';
import { daemonError, parse, type Dctx } from '../context';
import { ago, commandCell, dockerTable, portsCell, statusCell } from '../format';

const HEADER = ['CONTAINER ID', 'IMAGE', 'COMMAND', 'CREATED', 'STATUS', 'PORTS', 'NAMES'];

function filterFn(filter: string): (c: DockerContainer) => boolean {
  const eq = filter.indexOf('=');
  const key = eq >= 0 ? filter.slice(0, eq) : filter;
  const value = eq >= 0 ? filter.slice(eq + 1) : '';
  switch (key) {
    case 'name': {
      let re: RegExp;
      try {
        re = new RegExp(value);
      } catch {
        re = new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      }
      return (c) => re.test(c.name);
    }
    case 'id':
      return (c) => c.id.startsWith(value);
    case 'status':
      if (!['created', 'running', 'exited', 'restarting', 'removing', 'paused', 'dead'].includes(value)) {
        throw daemonError(`invalid filter 'status=${value}'`);
      }
      return (c) => c.state === value;
    case 'ancestor': {
      const ref = parseRef(value);
      return (c) => c.image === value || (ref.ok && normal(c.image) === ref.value.ref);
    }
    default:
      throw daemonError(`invalid filter '${key}'`);
  }
}

function normal(ref: string): string {
  const r = parseRef(ref);
  return r.ok ? r.value.ref : ref;
}

export function ps(ctx: Dctx, words: string[]): number {
  const { flags } = parse(
    words,
    [
      { name: 'all', short: 'a', type: 'bool' },
      { name: 'quiet', short: 'q', type: 'bool' },
      { name: 'filter', short: 'f', type: 'stringArray' },
      { name: 'no-trunc', type: 'bool' },
      { name: 'latest', short: 'l', type: 'bool' },
      { name: 'format', type: 'string', unsupported: true },
      { name: 'size', short: 's', type: 'bool', unsupported: true },
      { name: 'last', short: 'n', type: 'int', unsupported: true },
    ],
    'ps',
  );
  const filters = arr(flags, 'filter').map(filterFn);
  const all = bool(flags, 'all') || bool(flags, 'latest');
  let list = ctx.docker.containers
    .map((c, i) => ({ c, i }))
    .sort((a, b) => b.c.created - a.c.created || b.i - a.i)
    .map((x) => x.c)
    .filter((c) => all || c.state === 'running')
    .filter((c) => filters.every((f) => f(c)));
  if (bool(flags, 'latest')) list = list.slice(0, 1);
  const trunc = !bool(flags, 'no-trunc');
  if (bool(flags, 'quiet')) {
    if (list.length) ctx.out(list.map((c) => (trunc ? shortId(c.id) : c.id)).join('\n'));
    return 0;
  }
  const now = ctx.state.time;
  const rows = list.map((c) => [
    trunc ? shortId(c.id) : c.id,
    c.image,
    commandCell(c.argv, trunc),
    ago(now, c.created),
    statusCell(c, now),
    portsCell(c),
    c.name,
  ]);
  ctx.out(dockerTable([HEADER, ...rows]));
  return 0;
}
