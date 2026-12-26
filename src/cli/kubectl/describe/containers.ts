// Container sections shared by pod and pod-template describers.

import type { Container, ContainerState, ContainerStatus, PodTemplateSpec } from '../../../sim/types';
import { annotationLines, describeTime, labelLines, tolerationLines, type DescribeWriter } from './writer';

function portText(c: Container): { port: string; hostPort: string } {
  if (!c.ports?.length) return { port: '<none>', hostPort: '<none>' };
  return {
    port: c.ports.map((p) => `${p.containerPort}/${p.protocol ?? 'TCP'}`).join(', '),
    hostPort: c.ports.map((p) => `0/${p.protocol ?? 'TCP'}`).join(', '),
  };
}

function describeState(w: DescribeWriter, label: string, s: ContainerState): void {
  if (s.running) {
    w.line(2, `${label}:`, 'Running');
    w.line(3, 'Started:', describeTime(s.running.startedAt));
  } else if (s.waiting) {
    w.line(2, `${label}:`, 'Waiting');
    if (s.waiting.reason) w.line(3, 'Reason:', s.waiting.reason);
  } else if (s.terminated) {
    const t = s.terminated;
    w.line(2, `${label}:`, 'Terminated');
    if (t.reason) w.line(3, 'Reason:', t.reason);
    if (t.message) w.line(3, 'Message:', t.message);
    w.line(3, 'Exit Code:', String(t.exitCode));
    w.line(3, 'Started:', describeTime(t.startedAt));
    w.line(3, 'Finished:', describeTime(t.finishedAt));
  } else {
    w.line(2, `${label}:`, 'Waiting');
  }
}

function hasState(s: ContainerState): boolean {
  return Boolean(s.running ?? s.waiting ?? s.terminated);
}

export interface ContainerSectionOptions {
  /** " " for pod templates: kubectl indents template container names one extra space. */
  namePrefix: string;
  statuses?: ContainerStatus[];
  /** Mount line for the service-account volume (pods only). */
  mount?: string;
}

/** Container entries (the caller writes the "Containers:" heading). */
export function describeContainers(
  w: DescribeWriter,
  containers: Container[],
  opts: ContainerSectionOptions,
): void {
  for (const c of containers) {
    const status = opts.statuses?.find((s) => s.name === c.name);
    w.line(1, `${opts.namePrefix}${c.name}:`);
    if (status) w.line(2, 'Container ID:', status.containerID ?? '');
    w.line(2, 'Image:', c.image);
    if (status) w.line(2, 'Image ID:', status.imageID);
    const { port, hostPort } = portText(c);
    w.line(2, 'Port:', port);
    w.line(2, 'Host Port:', hostPort);
    if (c.command?.length) {
      w.line(2, 'Command:');
      for (const part of c.command) w.line(3, part);
    }
    if (c.args?.length) {
      w.line(2, 'Args:');
      for (const part of c.args) w.line(3, part);
    }
    if (status) {
      describeState(w, 'State', status.state);
      if (hasState(status.lastState)) describeState(w, 'Last State', status.lastState);
      w.line(2, 'Ready:', status.ready ? 'True' : 'False');
      w.line(2, 'Restart Count:', String(status.restartCount));
    }
    const limits = c.resources?.limits;
    const requests = c.resources?.requests;
    if (limits && Object.keys(limits).length) {
      w.line(2, 'Limits:');
      for (const [k, v] of Object.entries(limits).sort()) w.line(3, `${k}:`, v);
    }
    if (requests && Object.keys(requests).length) {
      w.line(2, 'Requests:');
      for (const [k, v] of Object.entries(requests).sort()) w.line(3, `${k}:`, v);
    }
    if (c.env?.length) {
      w.line(2, 'Environment:');
      for (const e of c.env) w.line(3, `${e.name}:`, e.value ?? '');
    } else {
      w.line(2, 'Environment:', '<none>');
    }
    if (opts.mount) {
      w.line(2, 'Mounts:');
      w.line(3, opts.mount);
    } else {
      w.line(2, 'Mounts:', '<none>');
    }
  }
}

/** "Pod Template:" section of Deployment / ReplicaSet describe. */
export function describePodTemplate(w: DescribeWriter, t: PodTemplateSpec): void {
  w.line(0, 'Pod Template:');
  w.list(1, 'Labels:', labelLines(t.metadata.labels));
  const ann = annotationLines(t.metadata.annotations);
  if (ann.length) w.list(1, 'Annotations:', ann);
  if (t.spec.serviceAccountName) w.line(1, 'Service Account:', t.spec.serviceAccountName);
  w.line(1, 'Containers:');
  describeContainers(w, t.spec.containers, { namePrefix: ' ' });
  w.line(1, 'Volumes:', '<none>');
  w.list(1, 'Node-Selectors:', labelLines(t.spec.nodeSelector));
  w.list(1, 'Tolerations:', tolerationLines(t.spec.tolerations));
}
