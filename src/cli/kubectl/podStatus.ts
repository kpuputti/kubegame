// kubectl's pod STATUS / READY / RESTARTS logic (printPod in
// k8s.io/kubernetes/pkg/printers/internalversion), for regular containers.

import { humanDuration } from '../../sim/time';
import type { Pod } from '../../sim/types';

export interface PodSummary {
  ready: string;
  status: string;
  restarts: string;
}

const TERMINAL = new Set(['Succeeded', 'Failed']);

export function podSummary(pod: Pod, now: number): PodSummary {
  const total = pod.spec.containers.length;
  let readyCount = 0;
  let restarts = 0;
  let lastRestart: number | undefined;
  let reason: string = pod.status.reason ?? pod.status.phase;
  let hasRunning = false;
  const statuses = pod.status.containerStatuses ?? [];
  for (let i = statuses.length - 1; i >= 0; i--) {
    const c = statuses[i]!;
    restarts += c.restartCount;
    const lastTerm = c.lastState.terminated;
    if (lastTerm && (lastRestart === undefined || lastRestart < lastTerm.finishedAt)) {
      lastRestart = lastTerm.finishedAt;
    }
    if (c.state.waiting?.reason) reason = c.state.waiting.reason;
    else if (c.state.terminated?.reason) reason = c.state.terminated.reason;
    else if (c.state.terminated) reason = `ExitCode:${c.state.terminated.exitCode}`;
    else if (c.ready && c.state.running) {
      hasRunning = true;
      readyCount++;
    }
  }
  if (reason === 'Completed' && hasRunning) {
    const ready = pod.status.conditions?.find((x) => x.type === 'Ready');
    reason = ready?.status === 'True' ? 'Running' : 'NotReady';
  }
  if (pod.metadata.deletionTimestamp !== undefined && !TERMINAL.has(pod.status.phase)) {
    reason = 'Terminating';
  }
  const restartText =
    lastRestart !== undefined ? `${restarts} (${humanDuration(now - lastRestart)} ago)` : String(restarts);
  return { ready: `${readyCount}/${total}`, status: reason, restarts: restartText };
}
