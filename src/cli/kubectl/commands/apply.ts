// kubectl apply -f, kubectl create -f, kubectl delete -f

import { applyObject, createObject, LAST_APPLIED } from '../../../sim/api/objects';
import { getObject } from '../../../sim/store';
import { objectFromManifest } from '../../../sim/api/manifest';
import { objectName } from '../../../sim/kinds/registry';
import { arr, str } from '../../flags';
import { notSupported } from '../../types';
import type { Kctx } from '../context';
import { KubectlError, parse } from '../context';
import { loadObjects, resolveFiles, whenDoing } from '../manifests';

function files(ctx: Kctx, words: string[], usage: string, extra: Parameters<typeof parse>[2] = []) {
  const parsed = parse(
    ctx,
    words,
    [
      { name: 'filename', short: 'f', type: 'stringArray' },
      { name: 'recursive', short: 'R', type: 'bool', unsupported: true },
      { name: 'kustomize', short: 'k', type: 'string', unsupported: true },
      { name: 'server-side', type: 'bool', unsupported: true },
      { name: 'prune', type: 'bool', unsupported: true },
      { name: 'force', type: 'bool', unsupported: true },
      { name: 'validate', type: 'string' },
      { name: 'dry-run', type: 'string' },
      { name: 'output', short: 'o', type: 'string' },
      ...extra,
    ],
    usage,
  );
  const paths = arr(parsed.flags, 'filename');
  return { ...parsed, paths };
}

function dryRun(flags: Record<string, unknown>): boolean {
  const v = flags['dry-run'];
  if (v === undefined || v === 'none') return false;
  if (v === 'client') return true;
  if (v === 'server') throw new KubectlError(notSupported('--dry-run=server'));
  throw new KubectlError(
    `error: Invalid dry-run value (${String(v)}). Must be "none", "server", or "client".`,
  );
}

export function runApply(ctx: Kctx, words: string[]): number {
  const { flags, paths, args } = files(ctx, words, 'apply');
  if (args[0] === 'edit-last-applied' || args[0] === 'view-last-applied' || args[0] === 'set-last-applied') {
    throw new KubectlError(notSupported(`kubectl apply ${args[0]}`));
  }
  if (!paths.length) {
    throw new KubectlError(
      `error: must specify one of -f and -k\n\nSee 'kubectl apply -h' for help and examples`,
    );
  }
  if (str(flags, 'output') !== undefined) throw new KubectlError(notSupported('-o with kubectl apply'));
  const dry = dryRun(flags);
  const { objects, errors } = loadObjects(ctx.state, resolveFiles(ctx.state, paths));
  if (!objects.length && !errors.length) throw new KubectlError('error: no objects passed to apply');
  for (const { decoded, source } of objects) {
    for (const w of decoded.warnings) ctx.err(w);
    ctx.call('get', decoded.info.kind, decoded.name);
    const live = getObject(
      ctx.state,
      decoded.info.kind,
      decoded.name,
      decoded.info.namespaced ? decoded.namespace : undefined,
    );
    if (live && live.metadata.annotations?.[LAST_APPLIED] === undefined) {
      const resource = decoded.info.group
        ? `${decoded.info.plural}.${decoded.info.group}`
        : decoded.info.plural;
      ctx.err(
        `Warning: resource ${resource}/${decoded.name} is missing the ${LAST_APPLIED} annotation which is required by kubectl apply. kubectl apply should only be used on resources created declaratively by either kubectl create --save-config or kubectl apply. The missing annotation will be patched automatically.`,
      );
    }
    const state = dry ? structuredClone(ctx.state) : ctx.state;
    const r = applyObject(state, decoded.manifest, () =>
      objectFromManifest(decoded.info, decoded.manifest, decoded.namespace),
    );
    if (!r.ok) {
      errors.push(whenDoing(r.error, r.error.code === 'AlreadyExists' ? 'creating' : 'patching', source));
      continue;
    }
    if (r.value.outcome !== 'unchanged')
      ctx.call(r.value.outcome === 'created' ? 'create' : 'patch', decoded.info.kind, decoded.name);
    ctx.out(
      `${objectName(decoded.info, r.value.obj.metadata.name)} ${r.value.outcome}${dry ? ' (dry run)' : ''}`,
    );
  }
  for (const e of errors) ctx.err(e);
  return errors.length ? 1 : 0;
}

export function runCreateFromFiles(ctx: Kctx, words: string[]): number {
  const { flags, paths } = files(ctx, words, 'create', [{ name: 'save-config', type: 'bool' }]);
  const dry = dryRun(flags);
  const { objects, errors } = loadObjects(ctx.state, resolveFiles(ctx.state, paths));
  if (!objects.length && !errors.length) throw new KubectlError('error: no objects passed to create');
  for (const { decoded, source } of objects) {
    for (const w of decoded.warnings) ctx.err(w);
    const state = dry ? structuredClone(ctx.state) : ctx.state;
    const r = createObject(state, objectFromManifest(decoded.info, decoded.manifest, decoded.namespace));
    if (!r.ok) {
      errors.push(whenDoing(r.error, 'creating', source));
      continue;
    }
    ctx.call('create', decoded.info.kind, r.value.metadata.name);
    ctx.out(`${objectName(decoded.info, r.value.metadata.name)} created${dry ? ' (dry run)' : ''}`);
  }
  for (const e of errors) ctx.err(e);
  return errors.length ? 1 : 0;
}
