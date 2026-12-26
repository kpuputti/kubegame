// Container sections shared by pod and pod-template describers.

import type {
  Container,
  ContainerState,
  ContainerStatus,
  PodTemplateSpec,
  Volume,
  VolumeMount,
} from '../../../sim/types';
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
  /** Extra mounts not in the container spec (the service-account token volume of pods). */
  extraMounts?: VolumeMount[];
}

/** "/etc/config from config (rw)" lines, sorted by mount path like kubectl. */
function mountLines(mounts: VolumeMount[]): string[] {
  return [...mounts]
    .sort((a, b) => (a.mountPath < b.mountPath ? -1 : a.mountPath > b.mountPath ? 1 : 0))
    .map((m) => {
      const flags = [m.readOnly ? 'ro' : 'rw'];
      if (m.subPath) flags.push(`path=${JSON.stringify(m.subPath)}`);
      return `${m.mountPath} from ${m.name} (${flags.join(',')})`;
    });
}

/** The "Volumes:" section (`indent` is " " inside pod templates). */
export function describeVolumes(w: DescribeWriter, level: number, volumes: Volume[], indent = ''): void {
  if (!volumes.length) {
    w.line(level, 'Volumes:', '<none>');
    return;
  }
  w.line(level, 'Volumes:');
  for (const v of volumes) {
    w.line(level + 1, `${indent}${v.name}:`);
    const raw = v as unknown as Record<string, Record<string, unknown> | undefined>;
    if (v.configMap) {
      w.line(level + 2, 'Type:', 'ConfigMap (a volume populated by a ConfigMap)');
      w.line(level + 2, 'Name:', v.configMap.name ?? '');
      w.line(level + 2, 'Optional:', String(v.configMap.optional ?? false));
    } else if (v.secret) {
      w.line(level + 2, 'Type:', 'Secret (a volume populated by a Secret)');
      w.line(level + 2, 'SecretName:', v.secret.secretName ?? '');
      w.line(level + 2, 'Optional:', String(v.secret.optional ?? false));
    } else if (v.emptyDir) {
      w.line(level + 2, 'Type:', "EmptyDir (a temporary directory that shares a pod's lifetime)");
      w.line(level + 2, 'Medium:', v.emptyDir.medium ?? '');
      w.line(level + 2, 'SizeLimit:', v.emptyDir.sizeLimit ?? '<unset>');
    } else if (raw.persistentVolumeClaim) {
      w.line(
        level + 2,
        'Type:',
        'PersistentVolumeClaim (a reference to a PersistentVolumeClaim in the same namespace)',
      );
      w.line(level + 2, 'ClaimName:', String(raw.persistentVolumeClaim.claimName ?? ''));
      w.line(level + 2, 'ReadOnly:', String(raw.persistentVolumeClaim.readOnly ?? false));
    } else if (raw.hostPath) {
      w.line(level + 2, 'Type:', 'HostPath (bare host directory volume)');
      w.line(level + 2, 'Path:', String(raw.hostPath.path ?? ''));
      w.line(level + 2, 'HostPathType:', String(raw.hostPath.type ?? ''));
    } else if (raw.projected && raw.projected.__serviceAccount) {
      w.line(level + 2, 'Type:', 'Projected (a volume that contains injected data from multiple sources)');
      w.line(level + 2, 'TokenExpirationSeconds:', '3607');
      w.line(level + 2, 'ConfigMapName:', 'kube-root-ca.crt');
      w.line(level + 2, 'Optional:', 'false');
      w.line(level + 2, 'DownwardAPI:', 'true');
    } else {
      w.line(level + 1, '<unknown>');
    }
  }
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
    const mounts = mountLines([...(c.volumeMounts ?? []), ...(opts.extraMounts ?? [])]);
    if (mounts.length) {
      w.line(2, 'Mounts:');
      for (const m of mounts) w.line(3, m);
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
  describeVolumes(w, 1, t.spec.volumes ?? [], ' ');
  w.list(1, 'Node-Selectors:', labelLines(t.spec.nodeSelector));
  w.list(1, 'Tolerations:', tolerationLines(t.spec.tolerations));
}
