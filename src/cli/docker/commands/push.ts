// docker push

import { shortId } from '../../../sim/docker/hash';
import { parseRef } from '../../../sim/docker/refs';
import { pushImage } from '../../../sim/docker/registry';
import { argCountError, parse, type Dctx } from '../context';

export function push(ctx: Dctx, words: string[]): number {
  const { args } = parse(
    words,
    [
      { name: 'quiet', short: 'q', type: 'bool' },
      { name: 'all-tags', short: 'a', type: 'bool', unsupported: true },
      { name: 'platform', type: 'string', unsupported: true },
    ],
    'push',
  );
  if (args.length !== 1) throw argCountError('push', '1 argument');
  const parsed = parseRef(args[0]!);
  const prefix = parsed.ok && parsed.value.defaultTag ? ['Using default tag: latest'] : [];
  const r = pushImage(ctx.state, args[0]!);
  if (!r.ok) {
    const lines = [...prefix, ...(r.lines ?? [])];
    if (lines.length) ctx.out(lines.join('\n'));
    ctx.err(
      r.error.startsWith('An image does not exist') ? `Error response from daemon: ${r.error}` : r.error,
    );
    return 1;
  }
  const p = r.value;
  ctx.out(
    [
      ...prefix,
      `The push refers to repository [${p.repository}]`,
      ...p.blobs.map(
        (b) =>
          `${shortId(b.id)}: ${b.existed ? (b.shared ? 'Already exists' : 'Layer already exists') : 'Pushed'}`,
      ),
      `${p.tag}: digest: sha256:${p.digest} size: ${p.size}`,
    ].join('\n'),
  );
  return 0;
}
