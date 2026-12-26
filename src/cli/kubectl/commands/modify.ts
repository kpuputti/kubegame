// kubectl scale, label, annotate, set image

import { patchObject } from '../../../sim/api/objects';
import { objectName, type KindInfo } from '../../../sim/kinds/registry';
import { matchesLabelQuery, parseLabelQuery } from '../../../sim/selectors';
import { listObjects } from '../../../sim/store';
import type { KubeObject } from '../../../sim/types';
import { bool, int, str } from '../../flags';
import { notSupported } from '../../types';
import type { Kctx } from '../context';
import { KubectlError, parse, resolveKind, resourceArgs } from '../context';

/** TYPE NAME or TYPE/NAME as the first argument(s); returns the rest. */
function oneTarget(args: string[], usage: string): { info: KindInfo; name: string; rest: string[] } {
  if (!args.length)
    throw new KubectlError(
      `error: You must provide one or more resources by argument or filename.\nSee 'kubectl ${usage} -h' for help and examples`,
    );
  if (args[0]!.includes('/')) {
    const [type, name] = args[0]!.split('/', 2) as [string, string];
    return { info: resolveKind(type), name, rest: args.slice(1) };
  }
  const info = resolveKind(args[0]!);
  if (args.length < 2) throw new KubectlError(`error: resource(s) were provided, but no name was specified`);
  return { info, name: args[1]!, rest: args.slice(2) };
}

export function runScale(ctx: Kctx, words: string[]): number {
  const { flags, args } = parse(
    ctx,
    words,
    [
      { name: 'replicas', type: 'int' },
      { name: 'current-replicas', type: 'int' },
      { name: 'selector', short: 'l', type: 'string', unsupported: true },
      { name: 'all', type: 'bool', unsupported: true },
      { name: 'filename', short: 'f', type: 'stringArray', unsupported: true },
      { name: 'timeout', type: 'string', unsupported: true },
    ],
    'scale',
  );
  const replicas = int(flags, 'replicas');
  if (replicas === undefined) throw new KubectlError('error: required flag(s) "replicas" not set');
  if (replicas < 0)
    throw new KubectlError(
      'error: The --replicas=COUNT flag is required, and COUNT must be greater than or equal to 0',
    );
  const { groups } = resourceArgs(args, 'scale');
  const current = int(flags, 'current-replicas');
  for (const { info, names } of groups) {
    if (info.kind !== 'Deployment' && info.kind !== 'ReplicaSet') {
      throw new KubectlError(`error: no scaler has been implemented for {"${info.group}" "${info.kind}"}`);
    }
    if (!names.length) throw new KubectlError('error: resource(s) were provided, but no name was specified');
    for (const name of names) {
      ctx.call('patch', info.kind, name);
      const r = patchObject(ctx.state, info.kind, name, ctx.namespace, (o) => {
        if (o.kind !== 'Deployment' && o.kind !== 'ReplicaSet') return;
        if (current !== undefined && (o.spec.replicas ?? 1) !== current) {
          return {
            code: 'Conflict',
            message: `error: Expected replicas to be ${current}, was ${o.spec.replicas ?? 1}`,
          };
        }
        o.spec.replicas = replicas;
      });
      if (!r.ok) throw new KubectlError(r.error.message);
      ctx.out(`${objectName(info, name)} scaled`);
    }
  }
  return 0;
}

interface KV {
  key: string;
  value?: string;
  remove: boolean;
}

const LABEL_VALUE = /^(([A-Za-z0-9][-A-Za-z0-9_.]*)?[A-Za-z0-9])?$/;

function parseKVs(rest: string[], what: 'label' | 'annotation'): KV[] {
  if (!rest.length) throw new KubectlError(`error: at least one ${what} update is required`);
  return rest.map((s) => {
    if (s.endsWith('-') && !s.includes('=')) return { key: s.slice(0, -1), remove: true };
    const i = s.indexOf('=');
    if (i <= 0) throw new KubectlError(`error: invalid ${what} spec: ${s}`);
    const value = s.slice(i + 1);
    // kubectl checks label values itself before sending anything (keys are left to the API server).
    if (what === 'label' && (value.length > 63 || !LABEL_VALUE.test(value))) {
      throw new KubectlError(
        `error: invalid label value: "${s}": a valid label must be an empty string or consist of alphanumeric characters, '-', '_' or '.', and must start and end with an alphanumeric character (e.g. 'MyValue',  or 'my_value',  or '12345', regex used for validation is '(([A-Za-z0-9][-A-Za-z0-9_.]*)?[A-Za-z0-9])?')`,
      );
    }
    return { key: s.slice(0, i), value, remove: false };
  });
}

function runMeta(ctx: Kctx, words: string[], what: 'label' | 'annotation'): number {
  const usage = what === 'label' ? 'label' : 'annotate';
  const { flags, args } = parse(
    ctx,
    words,
    [
      { name: 'overwrite', type: 'bool' },
      { name: 'selector', short: 'l', type: 'string' },
      { name: 'all', type: 'bool' },
      { name: 'list', type: 'bool', unsupported: true },
      { name: 'filename', short: 'f', type: 'stringArray', unsupported: true },
      { name: 'resource-version', type: 'string', unsupported: true },
    ],
    usage,
  );
  // Separate TYPE [NAME...] from key=value / key- arguments (like kubectl:
  // anything with "=" or a trailing "-" is an update, even with a "/" prefix).
  const isKV = (s: string) => s.includes('=') || (s.endsWith('-') && s.length > 1);
  const resArgs = args.filter((a) => !isKV(a));
  const kvArgs = args.filter((a) => isKV(a));
  const kvs = parseKVs(kvArgs, what);
  let targets: { info: KindInfo; name: string }[] = [];
  const query = str(flags, 'selector');
  if (query !== undefined || bool(flags, 'all')) {
    const info = resolveKind(resArgs[0] ?? '');
    const reqs = query === undefined ? [] : parseLabelQuery(query);
    if ('error' in reqs) throw new KubectlError(`error: ${reqs.error}`);
    targets = listObjects(ctx.state, info.kind, info.namespaced ? ctx.namespace : undefined)
      .filter((o) => matchesLabelQuery(o.metadata.labels, reqs))
      .map((o) => ({ info, name: o.metadata.name }));
  } else {
    const { groups } = resourceArgs(resArgs, usage);
    for (const g of groups) {
      if (!g.names.length)
        throw new KubectlError('error: resource(s) were provided, but no name was specified');
      for (const name of g.names) targets.push({ info: g.info, name });
    }
  }
  const overwrite = bool(flags, 'overwrite');
  for (const { info, name } of targets) {
    if (info.kind === 'Event' || info.kind === 'Endpoints' || info.kind === 'EndpointSlice') {
      throw new KubectlError(notSupported(`${usage} on ${info.plural}`));
    }
    ctx.call('patch', info.kind, name);
    let changed = false;
    let onlyRemovals = true;
    const missing: string[] = [];
    const r = patchObject(
      ctx.state,
      info.kind,
      name,
      info.namespaced ? ctx.namespace : undefined,
      (o: KubeObject) => {
        const field = what === 'label' ? 'labels' : 'annotations';
        const map: Record<string, string> = { ...(o.metadata[field] ?? {}) };
        for (const kv of kvs) {
          if (kv.remove) {
            if (kv.key in map) {
              delete map[kv.key];
              changed = true;
            } else if (what === 'label') missing.push(kv.key);
            continue;
          }
          onlyRemovals = false;
          const old = map[kv.key];
          if (old !== undefined && old !== kv.value && !overwrite) {
            return {
              code: 'Conflict',
              message:
                what === 'label'
                  ? `error: '${kv.key}' already has a value (${old}), and --overwrite is false`
                  : `error: --overwrite is false but found the following declared annotation(s): '${kv.key}' already has a value (${old})`,
            };
          }
          if (old !== kv.value) changed = true;
          map[kv.key] = kv.value!;
        }
        if (Object.keys(map).length) o.metadata[field] = map;
        else delete o.metadata[field];
      },
    );
    if (!r.ok) throw new KubectlError(r.error.message);
    for (const key of missing) ctx.out(`label "${key}" not found.`);
    // Like kubectl: "unlabeled" only when something was removed; an unchanged object is "not labeled".
    const verb = what === 'label' ? (onlyRemovals && changed ? 'unlabeled' : 'labeled') : 'annotated';
    ctx.out(`${objectName(info, name)} ${changed ? verb : `not ${verb}`}`);
  }
  return 0;
}

export const runLabel = (ctx: Kctx, words: string[]) => runMeta(ctx, words, 'label');
export const runAnnotate = (ctx: Kctx, words: string[]) => runMeta(ctx, words, 'annotation');

export function runSet(ctx: Kctx, words: string[]): number {
  const [sub, ...rest] = words;
  if (sub !== 'image') {
    throw new KubectlError(
      sub
        ? notSupported(`kubectl set ${sub}`)
        : `error: Required resource not specified.\nSee 'kubectl set -h' for help and examples`,
    );
  }
  const { args } = parse(
    ctx,
    rest,
    [
      { name: 'selector', short: 'l', type: 'string', unsupported: true },
      { name: 'all', type: 'bool', unsupported: true },
      { name: 'filename', short: 'f', type: 'stringArray', unsupported: true },
      { name: 'local', type: 'bool', unsupported: true },
    ],
    'set image',
  );
  const { info, name, rest: pairs } = oneTarget(args, 'set image');
  if (!pairs.length)
    throw new KubectlError(
      `error: at least one image update is required\nSee 'kubectl set image -h' for help and examples`,
    );
  const updates = pairs.map((p) => {
    const i = p.indexOf('=');
    if (i <= 0)
      throw new KubectlError(
        `error: there is no need to specify a resource type as a separate argument when passing arguments in resource/name form (e.g. 'kubectl get resource/<resource_name>' instead of 'kubectl get resource resource/<resource_name>'`,
      );
    return { container: p.slice(0, i), image: p.slice(i + 1) };
  });
  if (!['Pod', 'Deployment', 'ReplicaSet'].includes(info.kind)) {
    throw new KubectlError(notSupported(`kubectl set image on ${info.plural}`));
  }
  ctx.call('patch', info.kind, name);
  let changed = false;
  const r = patchObject(ctx.state, info.kind, name, ctx.namespace, (o) => {
    const containers =
      o.kind === 'Pod'
        ? o.spec.containers
        : o.kind === 'Deployment' || o.kind === 'ReplicaSet'
          ? o.spec.template.spec.containers
          : [];
    for (const u of updates) {
      const targets = u.container === '*' ? containers : containers.filter((c) => c.name === u.container);
      if (!targets.length)
        return { code: 'NotFound', message: `error: unable to find container named "${u.container}"` };
      for (const c of targets) {
        if (c.image !== u.image) changed = true;
        c.image = u.image;
      }
    }
  });
  if (!r.ok) throw new KubectlError(r.error.message);
  if (changed) ctx.out(`${objectName(info, name)} image updated`);
  return 0;
}
