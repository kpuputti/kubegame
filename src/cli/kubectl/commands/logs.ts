// kubectl logs

import { getObject, listObjects } from '../../../sim/store';
import { matchesSelector } from '../../../sim/selectors';
import type { Pod } from '../../../sim/types';
import { bool, int, str } from '../../flags';
import { notSupported } from '../../types';
import type { Kctx } from '../context';
import { KubectlError, parse, resolveKind } from '../context';

/** kubectl's ByLogging order: scheduled, running, ready, then oldest first. */
function loggingRank(a: Pod, b: Pod): number {
  const score = (p: Pod) => [
    p.spec.nodeName ? 0 : 1,
    p.status.phase === 'Running' ? 0 : p.status.phase === 'Pending' ? 1 : 2,
    p.status.conditions?.find((c) => c.type === 'Ready')?.status === 'True' ? 0 : 1,
  ];
  const sa = score(a);
  const sb = score(b);
  for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return sa[i]! - sb[i]!;
  return (
    a.metadata.creationTimestamp - b.metadata.creationTimestamp ||
    a.metadata.name.localeCompare(b.metadata.name)
  );
}

function podFor(ctx: Kctx, target: string): Pod {
  if (!target.includes('/')) {
    ctx.call('get', 'Pod', target);
    const pod = getObject(ctx.state, 'Pod', target, ctx.namespace);
    if (!pod) {
      throw new KubectlError(
        `error: error from server (NotFound): pods "${target}" not found in namespace "${ctx.namespace}"`,
      );
    }
    return pod;
  }
  const [type, name] = target.split('/', 2) as [string, string];
  const info = resolveKind(type);
  if (info.kind === 'Pod') return podFor(ctx, name);
  if (info.kind !== 'Deployment' && info.kind !== 'ReplicaSet' && info.kind !== 'Service') {
    throw new KubectlError(notSupported(`kubectl logs for ${info.plural}`));
  }
  ctx.call('get', info.kind, name);
  const owner = getObject(ctx.state, info.kind, name, ctx.namespace);
  if (!owner) {
    throw new KubectlError(
      `error: error from server (NotFound): ${info.group ? `${info.plural}.${info.group}` : info.plural} "${name}" not found in namespace "${ctx.namespace}"`,
    );
  }
  const pods = listObjects(ctx.state, 'Pod', ctx.namespace)
    .filter((p) =>
      owner.kind === 'Service'
        ? matchesSelector(p.metadata.labels, { matchLabels: owner.spec.selector ?? {} })
        : owner.kind === 'Deployment' || owner.kind === 'ReplicaSet'
          ? matchesSelector(p.metadata.labels, owner.spec.selector)
          : false,
    )
    .sort(loggingRank);
  if (!pods.length) throw new KubectlError(`error: timed out waiting for the condition`);
  if (pods.length > 1) ctx.err(`Found ${pods.length} pods, using pod/${pods[0]!.metadata.name}`);
  return pods[0]!;
}

export function runLogs(ctx: Kctx, words: string[]): number {
  const { flags, args } = parse(
    ctx,
    words,
    [
      { name: 'previous', short: 'p', type: 'bool' },
      { name: 'container', short: 'c', type: 'string' },
      { name: 'tail', type: 'int' },
      { name: 'timestamps', type: 'bool', unsupported: true },
      { name: 'follow', short: 'f', type: 'bool', unsupported: true },
      { name: 'since', type: 'string', unsupported: true },
      { name: 'all-containers', type: 'bool', unsupported: true },
      { name: 'selector', short: 'l', type: 'string', unsupported: true },
    ],
    'logs',
  );
  if (!args.length) {
    throw new KubectlError(
      `error: expected 'logs [-f] [-p] (POD | TYPE/NAME) [-c CONTAINER]'.\nPOD or TYPE/NAME is a required argument for the logs command\nSee 'kubectl logs -h' for help and examples`,
    );
  }
  if (args.length > 2)
    throw new KubectlError(`error: expected 'logs [-f] [-p] (POD | TYPE/NAME) [-c CONTAINER]'.`);
  const pod = podFor(ctx, args[0]!);
  let containerName = str(flags, 'container') ?? args[1];
  if (!containerName) {
    containerName = pod.spec.containers[0]!.name;
    if (pod.spec.containers.length > 1) {
      ctx.err(
        `Defaulted container "${containerName}" out of: ${pod.spec.containers.map((c) => c.name).join(', ')}`,
      );
    }
  }
  const podName = pod.metadata.name;
  if (!pod.spec.containers.some((c) => c.name === containerName)) {
    throw new KubectlError(`error: container ${containerName} is not valid for pod ${podName}`);
  }
  const cs = pod.status.containerStatuses?.find((s) => s.name === containerName);
  const rt = ctx.state.podRuntime[pod.metadata.uid]?.containers[containerName];
  if (!cs) return 0; // Not scheduled yet: kubectl prints nothing.
  let lines: string[];
  const bad = (why: string) =>
    new KubectlError(
      `Error from server (BadRequest): container "${containerName}" in pod "${podName}" ${why}`,
    );
  if (bool(flags, 'previous')) {
    if (!cs.lastState.terminated) {
      throw new KubectlError(
        `Error from server (BadRequest): previous terminated container "${containerName}" in pod "${podName}" not found`,
      );
    }
    // While waiting in CrashLoopBackOff, lastState is the run that just ended (still in `logs`).
    lines = cs.state.waiting ? (rt?.logs ?? []) : (rt?.previousLogs ?? []);
  } else if (cs.state.running || cs.state.terminated) {
    lines = rt?.logs ?? [];
  } else if (cs.lastState.terminated) {
    lines = rt?.logs ?? [];
  } else {
    const reason = cs.state.waiting?.reason ?? '';
    if (reason === 'ErrImagePull') throw bad("is waiting to start: image can't be pulled");
    if (reason === 'ImagePullBackOff') throw bad('is waiting to start: trying and failing to pull image');
    if (reason) throw bad(`is waiting to start: ${reason}`);
    throw bad('is waiting to start - no logs yet');
  }
  const tail = int(flags, 'tail');
  if (tail !== undefined && tail >= 0) lines = lines.slice(Math.max(0, lines.length - tail));
  if (lines.length) ctx.out(lines.join('\n'));
  return 0;
}
