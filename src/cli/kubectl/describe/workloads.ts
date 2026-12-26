import { ownedReplicaSets, templatesEqual } from '../../../sim/controllers/deployment';
import { formatSelector } from '../../../sim/selectors';
import { listObjects } from '../../../sim/store';
import type { Deployment, ReplicaSet, SimState } from '../../../sim/types';
import { describePodTemplate } from './containers';
import { controlledBy } from './pod';
import { annotationLines, DescribeWriter, describeTime, labelLines, writeEvents } from './writer';

function rsSummary(rs: ReplicaSet): string {
  return `${rs.metadata.name} (${rs.status.replicas}/${rs.spec.replicas ?? 1} replicas created)`;
}

export function describeDeployment(state: SimState, d: Deployment): string {
  const w = new DescribeWriter();
  const st = d.status;
  const replicas = d.spec.replicas ?? 1;
  w.line(0, 'Name:', d.metadata.name);
  w.line(0, 'Namespace:', d.metadata.namespace ?? 'default');
  w.line(0, 'CreationTimestamp:', describeTime(d.metadata.creationTimestamp));
  w.list(0, 'Labels:', labelLines(d.metadata.labels));
  w.list(0, 'Annotations:', annotationLines(d.metadata.annotations));
  w.line(0, 'Selector:', formatSelector(d.spec.selector));
  w.line(
    0,
    'Replicas:',
    `${replicas} desired | ${st.updatedReplicas ?? 0} updated | ${st.replicas ?? 0} total | ${st.availableReplicas ?? 0} available | ${st.unavailableReplicas ?? 0} unavailable`,
  );
  const strategy = d.spec.strategy ?? { type: 'RollingUpdate' };
  w.line(0, 'StrategyType:', strategy.type);
  w.line(0, 'MinReadySeconds:', String(d.spec.minReadySeconds ?? 0));
  if (strategy.type === 'RollingUpdate') {
    const ru = strategy.rollingUpdate ?? {};
    w.line(
      0,
      'RollingUpdateStrategy:',
      `${String(ru.maxUnavailable ?? '25%')} max unavailable, ${String(ru.maxSurge ?? '25%')} max surge`,
    );
  }
  describePodTemplate(w, d.spec.template);
  if (st.conditions?.length) {
    w.line(0, 'Conditions:');
    w.line(1, 'Type  ', 'Status', 'Reason');
    w.line(1, '----  ', '------', '------');
    for (const c of st.conditions) w.line(1, `${c.type}  `, c.status, c.reason);
  }
  const all = ownedReplicaSets(state, d);
  const newRS = all.find((rs) => templatesEqual(rs.spec.template, d.spec.template));
  const old = all.filter((rs) => rs !== newRS);
  w.line(0, 'OldReplicaSets:', old.length ? old.map(rsSummary).join(', ') : '<none>');
  w.line(0, 'NewReplicaSet:', newRS ? rsSummary(newRS) : '<none>');
  writeEvents(w, state, d);
  return w.render();
}

export function describeReplicaSet(state: SimState, rs: ReplicaSet): string {
  const w = new DescribeWriter();
  const pods = listObjects(state, 'Pod', rs.metadata.namespace).filter((p) =>
    p.metadata.ownerReferences?.some((o) => o.uid === rs.metadata.uid),
  );
  const count = (phase: string) => pods.filter((p) => p.status.phase === phase).length;
  w.line(0, 'Name:', rs.metadata.name);
  w.line(0, 'Namespace:', rs.metadata.namespace ?? 'default');
  w.line(0, 'Selector:', formatSelector(rs.spec.selector));
  w.list(0, 'Labels:', labelLines(rs.metadata.labels));
  w.list(0, 'Annotations:', annotationLines(rs.metadata.annotations));
  const owner = controlledBy(rs.metadata.ownerReferences);
  if (owner) w.line(0, 'Controlled By:', owner);
  w.line(0, 'Replicas:', `${rs.status.replicas} current / ${rs.spec.replicas ?? 1} desired`);
  w.line(
    0,
    'Pods Status:',
    `${count('Running')} Running / ${count('Pending')} Waiting / ${count('Succeeded')} Succeeded / ${count('Failed')} Failed`,
  );
  describePodTemplate(w, rs.spec.template);
  writeEvents(w, state, rs);
  return w.render();
}
