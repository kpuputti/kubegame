// docker pull

import { shortId } from '../../../sim/docker/hash';
import { pullImage, type PullSuccess } from '../../../sim/docker/registry';
import { bool } from '../../flags';
import { argCountError, daemonError, parse, type Dctx } from '../context';

/** The progress lines `docker pull` (and `docker run` for a missing image) prints. */
export function pullLines(p: PullSuccess): string[] {
  const lines = [`${p.ref.tag}: Pulling from ${p.ref.path}`];
  if (!p.upToDate && p.newLayers.length + p.existingLayers.length > 0) {
    // Docker 29 (containerd store, no TTY): every layer starts; layers the
    // machine already has say "Already exists"; the rest download, then
    // unpack, with the config blob's download reported among the unpacks.
    // Real pulls interleave these in varying order; ours is fixed.
    const ids = p.newLayers.map(shortId);
    const have = p.existingLayers.map(shortId);
    lines.push(...[...have, ...ids].map((id) => `${id}: Pulling fs layer`));
    lines.push(...have.map((id) => `${id}: Already exists`));
    lines.push(...ids.map((id) => `${id}: Download complete`));
    if (ids.length) lines.push(`${ids[0]}: Pull complete`);
    lines.push(`${shortId(p.image.configDigest)}: Download complete`);
    lines.push(...ids.slice(1).map((id) => `${id}: Pull complete`));
  }
  lines.push(`Digest: sha256:${p.digest}`);
  lines.push(`Status: ${p.upToDate ? 'Image is up to date for' : 'Downloaded newer image for'} ${p.ref.ref}`);
  return lines;
}

export function pull(ctx: Dctx, words: string[]): number {
  const { flags, args } = parse(
    words,
    [
      { name: 'quiet', short: 'q', type: 'bool' },
      { name: 'all-tags', short: 'a', type: 'bool', unsupported: true },
      { name: 'platform', type: 'string', unsupported: true },
    ],
    'pull',
  );
  if (args.length !== 1) throw argCountError('pull', '1 argument');
  const r = pullImage(ctx.state, args[0]!);
  if (!r.ok) throw daemonError(r.error);
  const p = r.value;
  const fullName = p.ref.host === 'docker.io' ? p.ref.full : p.ref.ref;
  if (bool(flags, 'quiet')) {
    ctx.out(fullName);
    return 0;
  }
  ctx.out([...(p.ref.defaultTag ? ['Using default tag: latest'] : []), ...pullLines(p), fullName].join('\n'));
  return 0;
}
