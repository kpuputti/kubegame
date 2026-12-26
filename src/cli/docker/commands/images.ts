// docker images (Docker 29 view: IMAGE / ID / DISK USAGE / CONTENT SIZE / EXTRA).

import { imageSizes } from '../../../sim/docker/localImages';
import { parseRef } from '../../../sim/docker/refs';
import { shortId } from '../../../sim/docker/hash';
import { humanSize } from '../../../sim/docker/units';
import { bool } from '../../flags';
import { DockerError, parse, USAGE, type Dctx } from '../context';

const HEADER = ['IMAGE', 'ID', 'DISK USAGE', 'CONTENT SIZE', 'EXTRA'];
const RIGHT = new Set([2, 3]);

/**
 * Columns separated by 3 spaces; size columns right-aligned; rows pad the last
 * column too. The ID column is as wide as an ID even with no rows.
 */
export function imagesTable(rows: string[][], idWidth = 12): string {
  const widths = HEADER.map((h, i) =>
    Math.max(h.length, i === 1 ? idWidth : 0, ...rows.map((r) => [...r[i]!].length)),
  );
  const line = (cells: string[], padLast: boolean) =>
    cells
      .map((c, i) => {
        if (RIGHT.has(i)) return c.padStart(widths[i]!);
        if (i === cells.length - 1 && !padLast) return c;
        return c.padEnd(widths[i]!);
      })
      .join('   ');
  return [line(HEADER, false), ...rows.map((r) => line(r, true))].join('\n');
}

export function images(ctx: Dctx, words: string[]): number {
  const { flags, args } = parse(
    words,
    [
      { name: 'all', short: 'a', type: 'bool' },
      { name: 'quiet', short: 'q', type: 'bool' },
      { name: 'no-trunc', type: 'bool' },
      { name: 'digests', type: 'bool', unsupported: true },
      { name: 'filter', short: 'f', type: 'stringArray', unsupported: true },
      { name: 'format', type: 'string', unsupported: true },
      { name: 'tree', type: 'bool', unsupported: true },
    ],
    'images',
  );
  if (args.length > 1) {
    throw new DockerError(
      `docker: 'docker images' requires at most 1 argument\n\nUsage:  ${USAGE.images}\n\nRun 'docker images --help' for more information`,
    );
  }
  let match: (ref: string) => boolean = () => true;
  if (args[0] !== undefined) {
    const p = parseRef(args[0]);
    if (!p.ok) return 0;
    const wanted = p.value;
    match = (ref) => {
      const r = parseRef(ref);
      if (!r.ok) return false;
      return wanted.defaultTag ? r.value.repo === wanted.repo : r.value.ref === wanted.ref;
    };
  }
  const trunc = !bool(flags, 'no-trunc');
  const rows: { ref: string; id: string; disk: number; content: number; inUse: boolean }[] = [];
  for (const img of ctx.docker.images) {
    const sizes = imageSizes(img);
    // EXTRA shows U for an image any container (running or stopped) was created from.
    const inUse = ctx.docker.containers.some((c) => c.imageId === img.id);
    for (const ref of img.repoTags) {
      if (match(ref))
        rows.push({ ref, id: img.id, disk: sizes.diskUsage, content: sizes.contentSize, inUse });
    }
  }
  rows.sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
  if (bool(flags, 'quiet')) {
    const ids = [...new Set(rows.map((r) => (trunc ? shortId(r.id) : `sha256:${r.id}`)))];
    if (ids.length) ctx.out(ids.join('\n'));
    return 0;
  }
  ctx.out(
    imagesTable(
      rows.map((r) => [
        r.ref,
        trunc ? shortId(r.id) : `sha256:${r.id}`,
        humanSize(r.disk),
        humanSize(r.content),
        r.inUse ? 'U' : '',
      ]),
      trunc ? 12 : 71,
    ),
  );
  return 0;
}
