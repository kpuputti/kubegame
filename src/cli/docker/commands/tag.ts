// docker tag

import { findLocalImage, tagImage } from '../../../sim/docker/localImages';
import { parseRef } from '../../../sim/docker/refs';
import { argCountError, daemonError, DockerError, parse, type Dctx } from '../context';

export function tag(ctx: Dctx, words: string[]): number {
  const { args } = parse(words, [], 'tag');
  if (args.length !== 2) throw argCountError('tag', '2 arguments');
  const [source, target] = args as [string, string];
  const image = findLocalImage(ctx.docker, source);
  if (!image) {
    const p = parseRef(source);
    throw daemonError(`No such image: ${p.ok ? p.value.ref : source}`);
  }
  const t = parseRef(target);
  if (!t.ok) {
    throw new DockerError(`Error parsing reference: "${target}" is not a valid repository/tag: ${t.error}`);
  }
  tagImage(ctx.docker, image, t.value.ref);
  return 0;
}
