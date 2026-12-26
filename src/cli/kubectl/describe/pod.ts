import { humanDuration } from '../../../sim/time';
import type { Pod, SimState } from '../../../sim/types';
import { saVolumeName, SA_MOUNT_PATH } from '../saVolume';
import { describeContainers } from './containers';
import {
  annotationLines,
  DescribeWriter,
  describeTime,
  labelLines,
  tolerationLines,
  writeEvents,
} from './writer';

/** "ReplicaSet/web-7d4f" for the "Controlled By" line. */
export function controlledBy(owners: Pod['metadata']['ownerReferences']): string | undefined {
  const c = owners?.find((o) => o.controller);
  return c ? `${c.kind}/${c.name}` : undefined;
}

export function describePod(state: SimState, pod: Pod): string {
  const w = new DescribeWriter();
  w.line(0, 'Name:', pod.metadata.name);
  w.line(0, 'Namespace:', pod.metadata.namespace ?? 'default');
  w.line(0, 'Priority:', String(pod.spec.priority ?? 0));
  w.line(0, 'Service Account:', pod.spec.serviceAccountName ?? 'default');
  w.line(0, 'Node:', pod.spec.nodeName ? `${pod.spec.nodeName}/${pod.status.hostIP ?? ''}` : '<none>');
  if (pod.status.startTime !== undefined) w.line(0, 'Start Time:', describeTime(pod.status.startTime));
  w.list(0, 'Labels:', labelLines(pod.metadata.labels));
  w.list(0, 'Annotations:', annotationLines(pod.metadata.annotations));
  if (pod.metadata.deletionTimestamp !== undefined) {
    const since = state.time - pod.metadata.deletionTimestamp;
    w.line(0, 'Status:', `Terminating (lasts ${since < -1 ? '<invalid>' : humanDuration(since)})`);
    w.line(0, 'Termination Grace Period:', `${pod.metadata.deletionGracePeriodSeconds ?? 30}s`);
  } else {
    w.line(0, 'Status:', pod.status.phase);
  }
  if (pod.status.reason) w.line(0, 'Reason:', pod.status.reason);
  if (pod.status.message) w.line(0, 'Message:', pod.status.message);
  w.line(0, 'IP:', pod.status.podIP ?? '');
  if (pod.status.podIP) {
    w.line(0, 'IPs:');
    w.line(1, 'IP:', pod.status.podIP);
  } else {
    w.line(0, 'IPs:', '<none>');
  }
  const owner = controlledBy(pod.metadata.ownerReferences);
  if (owner) w.line(0, 'Controlled By:', owner);
  const vol = saVolumeName(pod);
  w.line(0, 'Containers:');
  describeContainers(w, pod.spec.containers, {
    namePrefix: '',
    ...(pod.status.containerStatuses ? { statuses: pod.status.containerStatuses } : {}),
    mount: `${SA_MOUNT_PATH} from ${vol} (ro)`,
  });
  w.line(0, 'Conditions:');
  w.line(1, 'Type', 'Status');
  for (const c of pod.status.conditions ?? []) w.line(1, `${c.type} `, `${c.status} `);
  w.line(0, 'Volumes:');
  w.line(1, `${vol}:`);
  w.line(2, 'Type:', 'Projected (a volume that contains injected data from multiple sources)');
  w.line(2, 'TokenExpirationSeconds:', '3607');
  w.line(2, 'ConfigMapName:', 'kube-root-ca.crt');
  w.line(2, 'Optional:', 'false');
  w.line(2, 'DownwardAPI:', 'true');
  w.line(0, 'QoS Class:', pod.status.qosClass ?? 'BestEffort');
  w.list(0, 'Node-Selectors:', labelLines(pod.spec.nodeSelector));
  w.list(0, 'Tolerations:', tolerationLines(pod.spec.tolerations));
  writeEvents(w, state, pod);
  return w.render();
}
