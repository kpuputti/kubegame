// kubectl rollout status|history|undo|restart|pause|resume

import { patchObject } from '../../../sim/api/objects';
import {
  CHANGE_CAUSE_ANNOTATION,
  HASH_LABEL,
  ownedReplicaSets,
  REVISION_ANNOTATION,
  revisionOf,
  templatesEqual,
} from '../../../sim/controllers/deployment';
import { kindInfo, objectName, qualifiedResource } from '../../../sim/kinds/registry';
import { getObject } from '../../../sim/store';
import { toRfc3339 } from '../../../sim/time';
import type { Deployment, ReplicaSet } from '../../../sim/types';
import { int, str } from '../../flags';
import { DESCRIBE, tabwrite } from '../../tabwriter';
import { notSupported } from '../../types';
import type { Kctx } from '../context';
import { KubectlError, parse, resolveKind } from '../context';
import { describePodTemplate } from '../describe/containers';
import { DescribeWriter } from '../describe/writer';

const DEPLOY = kindInfo('Deployment')!;
/** Cap for `rollout status` without --timeout (the progress deadline fires at 600s by default). */
const MAX_STATUS_TICKS = 900;

function target(ctx: Kctx, args: string[], usage: string): Deployment {
  let type: string | undefined;
  let name: string | undefined;
  if (args[0]?.includes('/')) [type, name] = args[0].split('/', 2);
  else [type, name] = args;
  if (!type) {
    throw new KubectlError(
      `error: required resource not specified\nSee 'kubectl rollout ${usage} -h' for help and examples`,
    );
  }
  const info = resolveKind(type);
  if (info.kind !== 'Deployment')
    throw new KubectlError(notSupported(`kubectl rollout ${usage} for ${info.plural}`));
  if (!name) throw new KubectlError(`error: resource(s) were provided, but no name was specified`);
  ctx.call('get', 'Deployment', name);
  const d = getObject(ctx.state, 'Deployment', name, ctx.namespace);
  if (!d) throw new KubectlError(`Error from server (NotFound): deployments.apps "${name}" not found`);
  return d;
}

/** The message `kubectl rollout status` prints for the current state, and whether it's done. */
export function rolloutStatus(d: Deployment): { message: string; done: boolean; error?: string } {
  const st = d.status;
  const name = d.metadata.name;
  if ((d.metadata.generation ?? 1) > (st.observedGeneration ?? 0)) {
    return { message: 'Waiting for deployment spec update to be observed...', done: false };
  }
  const progressing = st.conditions?.find((c) => c.type === 'Progressing');
  if (progressing?.reason === 'ProgressDeadlineExceeded') {
    return { message: '', done: false, error: `error: deployment "${name}" exceeded its progress deadline` };
  }
  const want = d.spec.replicas ?? 1;
  const updated = st.updatedReplicas ?? 0;
  const total = st.replicas ?? 0;
  const available = st.availableReplicas ?? 0;
  if (updated < want) {
    return {
      message: `Waiting for deployment "${name}" rollout to finish: ${updated} out of ${want} new replicas have been updated...`,
      done: false,
    };
  }
  if (total > updated) {
    return {
      message: `Waiting for deployment "${name}" rollout to finish: ${total - updated} old replicas are pending termination...`,
      done: false,
    };
  }
  if (available < updated) {
    return {
      message: `Waiting for deployment "${name}" rollout to finish: ${available} of ${updated} updated replicas are available...`,
      done: false,
    };
  }
  return { message: `deployment "${name}" successfully rolled out`, done: true };
}

/** Parse a Go duration like "20s", "2m", "1m30s" to seconds; 0 means no timeout. */
function parseTimeout(v: string | undefined): number {
  if (v === undefined || v === '0' || v === '0s') return 0;
  const m = v.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!m || v === '')
    throw new KubectlError(
      `error: invalid argument "${v}" for "--timeout" flag: time: invalid duration "${v}"`,
    );
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

function status(ctx: Kctx, words: string[]): number {
  const { flags, args } = parse(
    ctx,
    words,
    [
      { name: 'timeout', type: 'string' },
      { name: 'watch', short: 'w', type: 'bool' },
      { name: 'revision', type: 'int', unsupported: true },
    ],
    'rollout status',
  );
  let d = target(ctx, args, 'status');
  const timeout = parseTimeout(str(flags, 'timeout'));
  const watch = flags.watch !== false;
  // Real kubectl takes a moment to start watching; by then the controller has seen the change.
  for (let i = 0; i < 2 && watch && (d.metadata.generation ?? 1) > (d.status.observedGeneration ?? 0); i++) {
    ctx.advance();
    d = getObject(ctx.state, 'Deployment', d.metadata.name, ctx.namespace) ?? d;
  }
  let lastRV = '';
  for (;;) {
    const s = rolloutStatus(d);
    if (s.error) throw new KubectlError(s.error);
    if (d.metadata.resourceVersion !== lastRV || s.done) ctx.out(s.message);
    lastRV = d.metadata.resourceVersion;
    if (s.done || !watch) return 0;
    if ((timeout && ctx.ticks >= timeout) || ctx.ticks >= MAX_STATUS_TICKS) {
      throw new KubectlError('error: timed out waiting for the condition');
    }
    ctx.advance();
    const next = getObject(ctx.state, 'Deployment', d.metadata.name, ctx.namespace);
    if (!next) throw new KubectlError(`error: deployment "${d.metadata.name}" was deleted`);
    d = next;
  }
}

function historyEntries(ctx: Kctx, d: Deployment): { revision: number; rs: ReplicaSet }[] {
  return ownedReplicaSets(ctx.state, d)
    .map((rs) => ({ revision: revisionOf(rs), rs }))
    .filter((e) => e.revision > 0)
    .sort((a, b) => a.revision - b.revision);
}

function history(ctx: Kctx, words: string[]): number {
  const { flags, args } = parse(
    ctx,
    words,
    [
      { name: 'revision', type: 'int' },
      { name: 'output', short: 'o', type: 'string', unsupported: true },
    ],
    'rollout history',
  );
  const d = target(ctx, args, 'history');
  const entries = historyEntries(ctx, d);
  const revision = int(flags, 'revision');
  if (revision !== undefined && revision !== 0) {
    const e = entries.find((x) => x.revision === revision);
    if (!e) throw new KubectlError(`error: unable to find the specified revision`);
    const template = structuredClone(e.rs.spec.template);
    const cause = e.rs.metadata.annotations?.[CHANGE_CAUSE_ANNOTATION];
    if (cause)
      template.metadata.annotations = { ...template.metadata.annotations, [CHANGE_CAUSE_ANNOTATION]: cause };
    const w = new DescribeWriter();
    describePodTemplate(w, template);
    ctx.out(`${objectName(DEPLOY, d.metadata.name)} with revision #${revision}\n${w.renderRaw().trimEnd()}`);
    return 0;
  }
  if (!entries.length) {
    ctx.out('No rollout history found.');
    return 0;
  }
  const rows = [
    'REVISION\tCHANGE-CAUSE',
    ...entries.map(
      (e) => `${e.revision}\t${e.rs.metadata.annotations?.[CHANGE_CAUSE_ANNOTATION] ?? '<none>'}`,
    ),
  ];
  ctx.out(`${objectName(DEPLOY, d.metadata.name)} \n${tabwrite(rows.join('\n'), DESCRIBE)}`);
  return 0;
}

const SKIP_ANNOTATIONS = new Set([
  'kubectl.kubernetes.io/last-applied-configuration',
  REVISION_ANNOTATION,
  'deployment.kubernetes.io/revision-history',
  'deployment.kubernetes.io/desired-replicas',
  'deployment.kubernetes.io/max-replicas',
  'deprecated.deployment.rollback.to',
]);

function undo(ctx: Kctx, words: string[]): number {
  const { flags, args } = parse(
    ctx,
    words,
    [
      { name: 'to-revision', type: 'int' },
      { name: 'dry-run', type: 'string', unsupported: true },
    ],
    'rollout undo',
  );
  const d = target(ctx, args, 'undo');
  const entries = historyEntries(ctx, d);
  const toRevision = int(flags, 'to-revision') ?? 0;
  let chosen: ReplicaSet | undefined;
  if (toRevision === 0) {
    if (entries.length < 2)
      throw new KubectlError(`error: no rollout history found for deployment "${d.metadata.name}"`);
    chosen = entries[entries.length - 2]!.rs;
  } else {
    chosen = entries.find((e) => e.revision === toRevision)?.rs;
    if (!chosen) throw new KubectlError(`error: unable to find specified revision ${toRevision} in history`);
  }
  const rev = revisionOf(chosen);
  if (templatesEqual(chosen.spec.template, d.spec.template)) {
    ctx.out(
      `${objectName(DEPLOY, d.metadata.name)} skipped rollback (current template already matches revision ${rev})`,
    );
    return 0;
  }
  ctx.call('patch', 'Deployment', d.metadata.name);
  const r = patchObject(ctx.state, 'Deployment', d.metadata.name, ctx.namespace, (o) => {
    if (o.kind !== 'Deployment') return;
    const template = structuredClone(chosen.spec.template);
    if (template.metadata.labels) delete template.metadata.labels[HASH_LABEL];
    o.spec.template = template;
    const annotations: Record<string, string> = {};
    for (const [k, v] of Object.entries(o.metadata.annotations ?? {}))
      if (SKIP_ANNOTATIONS.has(k)) annotations[k] = v;
    for (const [k, v] of Object.entries(chosen.metadata.annotations ?? {}))
      if (!SKIP_ANNOTATIONS.has(k)) annotations[k] = v;
    o.metadata.annotations = annotations;
  });
  if (!r.ok) throw new KubectlError(r.error.message);
  ctx.out(`${objectName(DEPLOY, d.metadata.name)} rolled back`);
  return 0;
}

function restart(ctx: Kctx, words: string[]): number {
  const { args } = parse(ctx, words, [], 'rollout restart');
  const d = target(ctx, args, 'restart');
  if (d.spec.paused) {
    throw new KubectlError(
      `error: ${qualifiedResource(DEPLOY)} "${d.metadata.name}" can't restart paused deployment (run rollout resume first)`,
    );
  }
  ctx.call('patch', 'Deployment', d.metadata.name);
  const r = patchObject(ctx.state, 'Deployment', d.metadata.name, ctx.namespace, (o) => {
    if (o.kind !== 'Deployment') return;
    o.spec.template.metadata.annotations = {
      ...o.spec.template.metadata.annotations,
      'kubectl.kubernetes.io/restartedAt': toRfc3339(ctx.state.time),
    };
  });
  if (!r.ok) throw new KubectlError(r.error.message);
  ctx.out(`${objectName(DEPLOY, d.metadata.name)} restarted`);
  return 0;
}

function pauseResume(ctx: Kctx, words: string[], pause: boolean): number {
  const usage = pause ? 'pause' : 'resume';
  const { args } = parse(ctx, words, [], `rollout ${usage}`);
  const d = target(ctx, args, usage);
  if (Boolean(d.spec.paused) === pause) {
    throw new KubectlError(
      `error: ${qualifiedResource(DEPLOY)} "${d.metadata.name}" is ${pause ? 'already paused' : 'not paused'}`,
    );
  }
  ctx.call('patch', 'Deployment', d.metadata.name);
  const r = patchObject(ctx.state, 'Deployment', d.metadata.name, ctx.namespace, (o) => {
    if (o.kind !== 'Deployment') return;
    if (pause) o.spec.paused = true;
    else delete o.spec.paused;
  });
  if (!r.ok) throw new KubectlError(r.error.message);
  ctx.out(`${objectName(DEPLOY, d.metadata.name)} ${pause ? 'paused' : 'resumed'}`);
  return 0;
}

export function runRollout(ctx: Kctx, words: string[]): number {
  const [sub, ...rest] = words;
  switch (sub) {
    case 'status':
      return status(ctx, rest);
    case 'history':
      return history(ctx, rest);
    case 'undo':
      return undo(ctx, rest);
    case 'restart':
      return restart(ctx, rest);
    case 'pause':
      return pauseResume(ctx, rest, true);
    case 'resume':
      return pauseResume(ctx, rest, false);
    case undefined:
      throw new KubectlError(
        `kubegame: kubectl rollout needs a subcommand: status, history, undo, restart, pause or resume.`,
      );
    default:
      throw new KubectlError(`error: unknown command "${sub}" for "kubectl rollout"`);
  }
}
