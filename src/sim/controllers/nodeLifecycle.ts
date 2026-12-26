// Node health: kubelets heartbeat while their node is up. When heartbeats
// stop for nodeMonitorGracePeriodSeconds, the node lifecycle controller
// marks the node Unknown/NotReady, taints it unreachable and marks its pods
// not ready. After the pods' tolerationSeconds (300 by default) the taint
// eviction controller deletes them; since the kubelet is gone they stay
// Terminating until the node comes back (see fixtures/real/k8s/node-failure.txt).

import { recordEvent, refOf } from '../events';
import { isTerminating, podsOnNode, setCondition } from '../kinds/pod';
import { listObjects, putObject } from '../store';
import type { Node, NodeCondition, SimState, Taint } from '../types';
import { markPodForDeletion } from './replicaset';

const UNREACHABLE = 'node.kubernetes.io/unreachable';

const READY_TEXT: Record<NodeCondition['type'], [string, string]> = {
  MemoryPressure: ['KubeletHasSufficientMemory', 'kubelet has sufficient memory available'],
  DiskPressure: ['KubeletHasNoDiskPressure', 'kubelet has no disk pressure'],
  PIDPressure: ['KubeletHasSufficientPID', 'kubelet has sufficient PID available'],
  Ready: ['KubeletReady', 'kubelet is posting ready status'],
};

/** The kubelet's nodeStatusReportFrequency default: how often it posts node status when nothing changes. (Its Lease heartbeat is separate, every 10 s.) */
const NODE_STATUS_REPORT_SECONDS = 300;

function readyHeartbeat(node: Node): number {
  return node.status.conditions.find((c) => c.type === 'Ready')?.lastHeartbeatTime ?? 0;
}

export function nodeReadyStatus(node: Node): NodeCondition['status'] {
  return node.status.conditions.find((c) => c.type === 'Ready')?.status ?? 'Unknown';
}

export function runNodeLifecycle(state: SimState): void {
  for (const node of listObjects(state, 'Node')) {
    const rt = state.nodeRuntime[node.metadata.name];
    if (!rt) continue;
    const name = node.metadata.name;
    if (rt.up) {
      rt.lastHeartbeat = state.time;
      if (nodeReadyStatus(node) !== 'True') {
        for (const c of node.status.conditions) {
          const [reason, message] = READY_TEXT[c.type];
          c.status = c.type === 'Ready' ? 'True' : 'False';
          c.reason = reason;
          c.message = message;
          c.lastHeartbeatTime = state.time;
          c.lastTransitionTime = state.time;
        }
        node.spec.taints = (node.spec.taints ?? []).filter((t) => t.key !== UNREACHABLE);
        if (node.spec.taints.length === 0) delete node.spec.taints;
        delete rt.notReadySince;
        putObject(state, node);
        recordEvent(state, {
          component: 'kubelet',
          object: refOf(node),
          reason: 'NodeReady',
          message: `Node ${name} status is now: NodeReady`,
          explain: `kubelet on ${name} is back and posting status again: node Ready`,
          host: name,
          // A kubelet that just started has no memory of the Events it sent before.
          fresh: true,
        });
      } else if (state.time - readyHeartbeat(node) >= NODE_STATUS_REPORT_SECONDS) {
        // With nothing changed, the kubelet still posts its node status every 5 minutes.
        for (const c of node.status.conditions) c.lastHeartbeatTime = state.time;
        putObject(state, node);
      }
      continue;
    }

    // Node is down: no heartbeats.
    const silentFor = state.time - rt.lastHeartbeat;
    if (nodeReadyStatus(node) === 'True' && silentFor > state.config.nodeMonitorGracePeriodSeconds) {
      for (const c of node.status.conditions) {
        c.status = 'Unknown';
        c.reason = 'NodeStatusUnknown';
        c.message = 'Kubelet stopped posting node status.';
        c.lastTransitionTime = state.time;
      }
      const taints: Taint[] = (node.spec.taints ?? []).filter((t) => t.key !== UNREACHABLE);
      taints.push({ key: UNREACHABLE, effect: 'NoExecute', timeAdded: state.time });
      taints.push({ key: UNREACHABLE, effect: 'NoSchedule', timeAdded: state.time });
      node.spec.taints = taints;
      rt.notReadySince = state.time;
      putObject(state, node);
      recordEvent(state, {
        component: 'node-lifecycle-controller',
        object: refOf(node),
        reason: 'NodeNotReady',
        message: `Node ${name} status is now: NodeNotReady`,
        explain: `Node lifecycle controller: no heartbeat from ${name} for ${silentFor}s (grace ${state.config.nodeMonitorGracePeriodSeconds}s), marking it NotReady and tainting it unreachable`,
      });
      for (const pod of podsOnNode(state, name)) {
        if (setCondition(pod, 'Ready', 'False', state.time)) putObject(state, pod);
      }
    }

    // Taint-based eviction.
    const noExecute = node.spec.taints?.find((t) => t.key === UNREACHABLE && t.effect === 'NoExecute');
    if (!noExecute) continue;
    for (const pod of podsOnNode(state, name)) {
      if (isTerminating(pod) || pod.status.phase === 'Succeeded' || pod.status.phase === 'Failed') continue;
      const tol = pod.spec.tolerations?.find(
        (t) =>
          (t.key === UNREACHABLE || (!t.key && t.operator === 'Exists')) &&
          (!t.effect || t.effect === 'NoExecute'),
      );
      if (tol && tol.tolerationSeconds === undefined) continue; // tolerates forever
      const after = tol?.tolerationSeconds ?? 0;
      if (state.time >= (noExecute.timeAdded ?? 0) + after) {
        markPodForDeletion(state, pod);
        recordEvent(state, {
          component: 'node-lifecycle-controller',
          object: refOf(pod),
          reason: 'TaintManagerEviction',
          // pkg/controller/tainteviction records with its own controller name.
          sourceComponent: 'taint-eviction-controller',
          message: `Marking for deletion Pod ${pod.metadata.namespace ?? 'default'}/${pod.metadata.name}`,
          explain: `taint-eviction-controller: ${pod.metadata.name} tolerated ${UNREACHABLE} for ${after}s and time is up; deleting it so its controller can replace it`,
        });
      }
    }
  }
}
