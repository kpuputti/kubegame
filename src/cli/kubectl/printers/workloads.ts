import { formatSelector } from '../../../sim/selectors';
import type { Deployment, Pod, PodTemplateSpec, ReplicaSet } from '../../../sim/types';
import { podSummary } from '../podStatus';
import { age, type TablePrinter } from './types';

function templateCols(t: PodTemplateSpec): string[] {
  return [t.spec.containers.map((c) => c.name).join(','), t.spec.containers.map((c) => c.image).join(',')];
}

export const podPrinter: TablePrinter<Pod> = {
  headers: ['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE'],
  wideHeaders: ['IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'],
  row: (p, state) => {
    const s = podSummary(p, state.time);
    return [p.metadata.name, s.ready, s.status, s.restarts, age(state, p.metadata.creationTimestamp)];
  },
  wideRow: (p) => [p.status.podIP ?? '<none>', p.spec.nodeName ?? '<none>', '<none>', '<none>'],
};

export const deploymentPrinter: TablePrinter<Deployment> = {
  headers: ['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE'],
  wideHeaders: ['CONTAINERS', 'IMAGES', 'SELECTOR'],
  row: (d, state) => [
    d.metadata.name,
    `${d.status.readyReplicas ?? 0}/${d.spec.replicas ?? 1}`,
    String(d.status.updatedReplicas ?? 0),
    String(d.status.availableReplicas ?? 0),
    age(state, d.metadata.creationTimestamp),
  ],
  wideRow: (d) => [...templateCols(d.spec.template), formatSelector(d.spec.selector)],
};

export const replicaSetPrinter: TablePrinter<ReplicaSet> = {
  headers: ['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'],
  wideHeaders: ['CONTAINERS', 'IMAGES', 'SELECTOR'],
  row: (rs, state) => [
    rs.metadata.name,
    String(rs.spec.replicas ?? 1),
    String(rs.status.replicas),
    String(rs.status.readyReplicas ?? 0),
    age(state, rs.metadata.creationTimestamp),
  ],
  wideRow: (rs) => [...templateCols(rs.spec.template), formatSelector(rs.spec.selector)],
};
