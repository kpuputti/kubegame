// `kubectl run -i` / `--rm`: wait for the pod, stream its output, and
// optionally delete it afterwards. Output wording matches kubectl v1.38 on
// a kind cluster (see docs/SIMPLIFICATIONS.md for the attach race).

import { deleteObject } from '../../../sim/api/objects';
import { findByUid, getObject } from '../../../sim/store';
import type { Pod } from '../../../sim/types';
import type { Kctx } from '../context';
import { KubectlError } from '../context';

/** kubectl's --pod-running-timeout default (1m). */
const POD_RUNNING_TIMEOUT = 60;
/** How long the simulator follows an attached container before giving up. */
const MAX_ATTACH_SECONDS = 300;
const MAX_DELETE_WAIT = 60;

export const RECORDED_WARNING =
  'All commands and output from this session will be recorded in container logs, including credentials and sensitive information passed through the command prompt.';
export const PROMPT_HINT = "If you don't see a command prompt, try pressing enter.";

function containerStatus(pod: Pod | undefined) {
  return pod?.status.containerStatuses?.[0];
}

export function runAttached(ctx: Kctx, name: string, remove: boolean): number {
  const ns = ctx.namespace;
  const pod = () => getObject(ctx.state, 'Pod', name, ns);
  const started = () => {
    const cs = containerStatus(pod());
    return Boolean(cs?.state.running ?? cs?.state.terminated ?? cs?.lastState.terminated);
  };
  for (let n = 0; n < POD_RUNNING_TIMEOUT && !started(); n++) ctx.advance();
  if (!started()) throw new KubectlError('error: timed out waiting for the condition');

  const uid = pod()!.metadata.uid;
  const containerName = pod()!.spec.containers[0]!.name;
  const firstRestartCount = containerStatus(pod())?.restartCount ?? 0;
  ctx.err(RECORDED_WARNING);
  ctx.err(PROMPT_HINT);
  let printed = 0;
  const flush = () => {
    const logs = ctx.state.podRuntime[uid]?.containers[containerName]?.logs ?? [];
    if (logs.length > printed) ctx.out(logs.slice(printed).join('\n'));
    printed = logs.length;
  };
  // The session ends when the attached container exits (a restart counts as exiting).
  const ended = () => {
    const cs = containerStatus(pod());
    return !cs || Boolean(cs.state.terminated) || cs.restartCount > firstRestartCount;
  };
  flush();
  let n = 0;
  while (!ended() && n < MAX_ATTACH_SECONDS) {
    ctx.advance();
    n++;
    // After a restart the logs belong to a new container instance; this session never sees them.
    if ((containerStatus(pod())?.restartCount ?? firstRestartCount) === firstRestartCount) flush();
  }
  if (!ended()) {
    ctx.err(
      `kubegame: ${name} is still running. The simulator stops following attached containers after ${MAX_ATTACH_SECONDS / 60} minutes; the pod keeps running (see kubectl logs ${name}).`,
    );
    return 0;
  }

  const finalPod = pod();
  if (remove && finalPod) {
    ctx.call('delete', 'Pod', name);
    const r = deleteObject(ctx.state, 'Pod', name, ns, {});
    if (!r.ok) throw new KubectlError(r.error.message);
    for (let i = 0; i < MAX_DELETE_WAIT && findByUid(ctx.state, uid); i++) ctx.advance();
    ctx.out(`pod "${name}" deleted from ${ns} namespace`);
  }
  const terminated = containerStatus(finalPod)?.state.terminated;
  if (finalPod?.status.phase !== 'Failed' || !terminated) return 0;
  if (terminated.exitCode === 0) throw new KubectlError(`pod ${ns}/${name} failed with unknown exit code`);
  const message = terminated.message ? `\n${terminated.message}` : '';
  throw new KubectlError(
    `pod ${ns}/${name} terminated (${terminated.reason ?? 'Error'})${message}`,
    terminated.exitCode,
  );
}
