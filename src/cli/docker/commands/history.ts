// docker history

import { findLocalImage } from '../../../sim/docker/localImages';
import { parseRef } from '../../../sim/docker/refs';
import { shortId } from '../../../sim/docker/hash';
import { humanSize } from '../../../sim/docker/units';
import { bool } from '../../flags';
import { argCountError, daemonError, parse, type Dctx } from '../context';
import { ago, dockerTable, ellipsis } from '../format';

export function history(ctx: Dctx, words: string[]): number {
  const { flags, args } = parse(
    words,
    [
      { name: 'no-trunc', type: 'bool' },
      { name: 'quiet', short: 'q', type: 'bool' },
      { name: 'human', short: 'H', type: 'bool' },
      { name: 'format', type: 'string', unsupported: true },
      { name: 'platform', type: 'string', unsupported: true },
    ],
    'history',
  );
  if (args.length !== 1) throw argCountError('history', '1 argument');
  const image = findLocalImage(ctx.docker, args[0]!);
  if (!image) {
    const p = parseRef(args[0]!);
    throw daemonError(`No such image: ${p.ok ? p.value.ref : args[0]}`);
  }
  const trunc = !bool(flags, 'no-trunc');
  const id = trunc ? shortId(image.id) : `sha256:${image.id}`;
  const entries = [...image.layers].reverse();
  if (bool(flags, 'quiet')) {
    ctx.out(entries.map((_, i) => (i === 0 ? id : '<missing>')).join('\n'));
    return 0;
  }
  const now = ctx.state.time;
  const rows = entries.map((l, i) => [
    i === 0 ? id : '<missing>',
    ago(now, l.created),
    trunc ? ellipsis(l.createdBy, 45) : l.createdBy,
    humanSize(l.sizeBytes),
    l.comment ?? 'buildkit.dockerfile.v0',
  ]);
  ctx.out(dockerTable([['IMAGE', 'CREATED', 'CREATED BY', 'SIZE', 'COMMENT'], ...rows]));
  return 0;
}
