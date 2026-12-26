// kubectl delete

import { deleteObject } from '../../../sim/api/objects';
import type { KindInfo } from '../../../sim/kinds/registry';
import { matchesLabelQuery, parseLabelQuery } from '../../../sim/selectors';
import { findByUid, listObjects } from '../../../sim/store';
import { settleControllers } from '../../../sim/tick';
import type { KubeObject } from '../../../sim/types';
import { arr, bool, int, str } from '../../flags';
import { notSupported } from '../../types';
import type { Kctx } from '../context';
import { KubectlError, parse, resourceArgs } from '../context';
import { loadObjects, resolveFiles, whenDoing } from '../manifests';

const DELETABLE = new Set(['Pod', 'Deployment', 'ReplicaSet', 'Service']);
/** Longest a `kubectl delete` waits for objects to disappear before returning. */
const MAX_WAIT_TICKS = 120;

interface Target {
  info: KindInfo;
  name: string;
  source?: string;
}

export function runDelete(ctx: Kctx, words: string[]): number {
  const { flags, args } = parse(
    ctx,
    words,
    [
      { name: 'filename', short: 'f', type: 'stringArray' },
      { name: 'selector', short: 'l', type: 'string' },
      { name: 'all', type: 'bool' },
      { name: 'grace-period', type: 'int' },
      { name: 'force', type: 'bool' },
      { name: 'now', type: 'bool' },
      { name: 'wait', type: 'bool' },
      { name: 'ignore-not-found', type: 'bool' },
      { name: 'cascade', type: 'string' },
      { name: 'recursive', short: 'R', type: 'bool', unsupported: true },
      { name: 'field-selector', type: 'string', unsupported: true },
      { name: 'output', short: 'o', type: 'string', unsupported: true },
    ],
    'delete',
  );
  const cascade = str(flags, 'cascade');
  if (cascade !== undefined && cascade !== 'background' && cascade !== 'true') {
    throw new KubectlError(notSupported(`--cascade=${cascade}`));
  }
  const force = bool(flags, 'force');
  let grace = int(flags, 'grace-period');
  if (bool(flags, 'now')) grace = 1;
  if (force && grace === undefined) grace = 0;
  // kubectl turns --grace-period=0 into 1 unless --force is given (prevents accidental data loss).
  if (grace === 0 && !force) grace = 1;
  if (grace !== undefined && grace < 0) grace = undefined;

  const targets: Target[] = [];
  const errors: string[] = [];
  const paths = arr(flags, 'filename');
  if (paths.length) {
    const { objects, errors: decodeErrors } = loadObjects(ctx.state, resolveFiles(ctx.state, paths));
    errors.push(...decodeErrors);
    for (const o of objects) targets.push({ info: o.decoded.info, name: o.decoded.name, source: o.source });
  } else {
    const { groups } = resourceArgs(args, 'delete');
    const query = str(flags, 'selector');
    for (const { info, names } of groups) {
      if (names.length) {
        if (query !== undefined || bool(flags, 'all')) {
          throw new KubectlError('error: name cannot be provided when a selector is specified');
        }
        for (const name of names) targets.push({ info, name });
        continue;
      }
      if (query === undefined && !bool(flags, 'all')) {
        throw new KubectlError(`error: resource(s) were provided, but no name was specified`);
      }
      const reqs = query === undefined ? [] : parseLabelQuery(query);
      if ('error' in reqs) throw new KubectlError(`error: ${reqs.error}`);
      const matches = listObjects(ctx.state, info.kind, info.namespaced ? ctx.namespace : undefined).filter(
        (o) => matchesLabelQuery(o.metadata.labels, reqs),
      );
      for (const o of matches) targets.push({ info, name: o.metadata.name });
    }
    if (!targets.length && !errors.length) {
      ctx.err('No resources found');
      return 0;
    }
  }

  const deleted: KubeObject[] = [];
  for (const t of targets) {
    if (!DELETABLE.has(t.info.kind)) throw new KubectlError(notSupported(`deleting ${t.info.plural}`));
    ctx.call('delete', t.info.kind, t.name);
    const r = deleteObject(ctx.state, t.info.kind, t.name, t.info.namespaced ? ctx.namespace : undefined, {
      ...(grace !== undefined ? { gracePeriodSeconds: grace } : {}),
      force: force && grace === 0,
    });
    if (!r.ok) {
      if (bool(flags, 'ignore-not-found') && r.error.code === 'NotFound') continue;
      errors.push(t.source ? whenDoing(r.error, 'deleting', t.source) : r.error.message);
      continue;
    }
    deleted.push(r.value);
    const what = `${t.info.group ? `${t.info.singular}.${t.info.group}` : t.info.singular} "${t.name}"`;
    const verb = force && grace === 0 ? 'force deleted' : 'deleted';
    ctx.out(t.info.namespaced ? `${what} ${verb} from ${ctx.namespace} namespace` : `${what} ${verb}`);
  }
  if (force && grace === 0 && deleted.length) {
    ctx.output.unshift({
      stream: 'err',
      text: 'Warning: Immediate deletion does not wait for confirmation that the running resource has been terminated. The resource may continue to run on the cluster indefinitely.',
    });
  }
  // --wait (default true): block until the objects are really gone.
  if (flags.wait !== false) {
    // Controllers see the deletion before kubectl starts waiting, so a replacement Pod starts at once.
    if (deleted.length) ctx.events.push(...settleControllers(ctx.state));
    let n = 0;
    while (n < MAX_WAIT_TICKS && deleted.some((o) => findByUid(ctx.state, o.metadata.uid))) {
      ctx.advance();
      n++;
    }
  }
  for (const e of errors) ctx.err(e);
  return errors.length ? 1 : 0;
}
