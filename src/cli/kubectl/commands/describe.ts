// kubectl describe

import { notFound } from '../../../sim/api/objects';
import { matchesLabelQuery, parseLabelQuery } from '../../../sim/selectors';
import { getObject, listObjects } from '../../../sim/store';
import type { KubeObject } from '../../../sim/types';
import { str } from '../../flags';
import { notSupported } from '../../types';
import type { Kctx } from '../context';
import { KubectlError, parse, resourceArgs } from '../context';
import { DESCRIBERS } from '../describe';
import { ENDPOINTS_DEPRECATION } from '../printers/network';

export function runDescribe(ctx: Kctx, words: string[]): number {
  const { flags, args } = parse(
    ctx,
    words,
    [
      { name: 'selector', short: 'l', type: 'string' },
      { name: 'all-namespaces', short: 'A', type: 'bool' },
      { name: 'show-events', type: 'bool', unsupported: true },
    ],
    'describe',
  );
  const { groups } = resourceArgs(args, 'describe');
  const query = str(flags, 'selector');
  const reqs = query === undefined ? [] : parseLabelQuery(query);
  if ('error' in reqs) throw new KubectlError(`error: ${reqs.error}`);

  const found: KubeObject[] = [];
  const errors: string[] = [];
  for (const { info, names } of groups) {
    const describer = DESCRIBERS[info.kind];
    if (!describer) throw new KubectlError(notSupported(`describing ${info.plural}`));
    const ns = info.namespaced ? ctx.namespace : undefined;
    if (names.length) {
      for (const n of names) {
        ctx.call('get', info.kind, n);
        const o = getObject(ctx.state, info.kind, n, ns);
        if (o) found.push(o);
        else errors.push(notFound(info, n).message);
      }
    } else {
      ctx.call('list', info.kind);
      found.push(
        ...listObjects(ctx.state, info.kind, ns).filter((o) => matchesLabelQuery(o.metadata.labels, reqs)),
      );
    }
  }
  if (groups.some((g) => g.info.kind === 'Endpoints')) ctx.err(ENDPOINTS_DEPRECATION);
  if (!found.length && !errors.length) {
    ctx.err(`No resources found in ${ctx.namespace} namespace.`);
    return 0;
  }
  const texts = found.map((o) => DESCRIBERS[o.kind]!(ctx.state, o).trimEnd());
  if (texts.length) ctx.out(texts.join('\n\n\n'));
  for (const e of errors) ctx.err(e);
  return errors.length ? 1 : 0;
}
