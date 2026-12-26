import { allPods, parseCpu, parseMemory, podRequests } from '../../../sim/kinds/pod';
import { hashString } from '../../../sim/rng';
import { humanDuration } from '../../../sim/time';
import type { Node, Pod, SimState } from '../../../sim/types';
import { nodeRoles } from '../printers/cluster';
import { annotationLines, DescribeWriter, describeTime, labelLines, writeEvents } from './writer';

/** Node disk size reported as ephemeral-storage capacity (bytes, as on the capture machine). */
const EPHEMERAL_STORAGE = '105087164416';

function pct(used: number, total: number): string {
  return total > 0 ? `${Math.floor((used / total) * 100)}%` : '0%';
}

function cpuText(milli: number): string {
  return milli === 0 ? '0' : milli % 1000 === 0 ? String(milli / 1000) : `${milli}m`;
}

function memText(bytes: number): string {
  if (bytes === 0) return '0';
  const mi = 1024 * 1024;
  return bytes % mi === 0 ? `${bytes / mi}Mi` : String(bytes);
}

function podLimits(p: Pod): { cpu: number; memory: number } {
  let cpu = 0;
  let memory = 0;
  for (const c of p.spec.containers) {
    cpu += parseCpu(c.resources?.limits?.cpu);
    memory += parseMemory(c.resources?.limits?.memory);
  }
  return { cpu, memory };
}

function fakeId(seed: string, n: number): string {
  let s = '';
  for (let i = 0; s.length < n; i++) s += hashString(`${seed}/${i}`).toString(16).padStart(8, '0');
  return s.slice(0, n);
}

export function describeNode(state: SimState, node: Node): string {
  const w = new DescribeWriter();
  const name = node.metadata.name;
  w.line(0, 'Name:', name);
  w.line(0, 'Roles:', nodeRoles(node));
  w.list(0, 'Labels:', labelLines(node.metadata.labels));
  w.list(0, 'Annotations:', annotationLines(node.metadata.annotations));
  w.line(0, 'CreationTimestamp:', describeTime(node.metadata.creationTimestamp));
  w.list(
    0,
    'Taints:',
    (node.spec.taints ?? []).map((t) => `${t.key}${t.value ? `=${t.value}` : ''}:${t.effect}`),
  );
  w.line(0, 'Unschedulable:', String(node.spec.unschedulable ?? false));
  const rt = state.nodeRuntime[name];
  w.line(0, 'Lease:');
  w.line(1, 'HolderIdentity:', name);
  w.line(1, 'AcquireTime:', '<unset>');
  w.line(1, 'RenewTime:', describeTime(rt?.lastHeartbeat ?? node.metadata.creationTimestamp));
  w.line(0, 'Conditions:');
  w.line(1, 'Type', 'Status', 'LastHeartbeatTime', 'LastTransitionTime', 'Reason', 'Message');
  w.line(1, '----', '------', '-----------------', '------------------', '------', '-------');
  for (const c of node.status.conditions) {
    // kubectl's format is "%v \t%v \t%s \t%s \t%v \t%v": every data cell but the last ends in a space.
    w.line(
      1,
      `${c.type} `,
      `${c.status} `,
      `${describeTime(c.lastHeartbeatTime)} `,
      `${describeTime(c.lastTransitionTime)} `,
      `${c.reason} `,
      c.message,
    );
  }
  w.line(0, 'Addresses:');
  for (const a of node.status.addresses) w.line(1, `${a.type}:`, a.address);
  for (const [label, res] of [
    ['Capacity:', node.status.capacity],
    ['Allocatable:', node.status.allocatable],
  ] as const) {
    // Resources are listed alphabetically; disk and hugepages aren't modelled (fixed values).
    w.line(0, label);
    w.line(1, 'cpu:', res.cpu);
    w.line(1, 'ephemeral-storage:', EPHEMERAL_STORAGE);
    w.line(1, 'hugepages-1Gi:', '0');
    w.line(1, 'hugepages-2Mi:', '0');
    w.line(1, 'memory:', res.memory);
    w.line(1, 'pods:', res.pods);
  }
  const info = node.status.nodeInfo;
  w.line(0, 'System Info:');
  w.line(1, 'Machine ID:', fakeId(`${name}/machine`, 32));
  const u = fakeId(`${name}/uuid`, 32);
  w.line(
    1,
    'System UUID:',
    `${u.slice(0, 8)}-${u.slice(8, 12)}-${u.slice(12, 16)}-${u.slice(16, 20)}-${u.slice(20)}`,
  );
  const b = fakeId(`${name}/boot`, 32);
  w.line(
    1,
    'Boot ID:',
    `${b.slice(0, 8)}-${b.slice(8, 12)}-${b.slice(12, 16)}-${b.slice(16, 20)}-${b.slice(20)}`,
  );
  w.line(1, 'Kernel Version:', info.kernelVersion);
  w.line(1, 'OS Image:', info.osImage);
  w.line(1, 'Operating System:', info.operatingSystem);
  w.line(1, 'Architecture:', info.architecture);
  w.line(1, 'Container Runtime Version:', info.containerRuntimeVersion);
  w.line(1, 'Kubelet Version:', info.kubeletVersion);
  if (node.spec.podCIDR) {
    w.line(0, 'PodCIDR:', node.spec.podCIDR);
    w.line(0, 'PodCIDRs:', node.spec.podCIDR);
  }
  const pods = allPods(state).filter(
    (p) => p.spec.nodeName === name && p.status.phase !== 'Succeeded' && p.status.phase !== 'Failed',
  );
  const cpuCap = parseCpu(node.status.allocatable.cpu);
  const memCap = parseMemory(node.status.allocatable.memory);
  w.line(0, 'Non-terminated Pods:', `(${pods.length} in total)`);
  w.line(1, 'Namespace', 'Name', 'CPU Requests', 'CPU Limits', 'Memory Requests', 'Memory Limits', 'Age');
  w.line(1, '---------', '----', '------------', '----------', '---------------', '-------------', '---');
  let cpuSum = 0;
  let memSum = 0;
  let cpuLim = 0;
  let memLim = 0;
  for (const p of pods) {
    const r = podRequests(p);
    const l = podLimits(p);
    cpuSum += r.cpu;
    memSum += r.memory;
    cpuLim += l.cpu;
    memLim += l.memory;
    w.line(
      1,
      p.metadata.namespace ?? 'default',
      p.metadata.name,
      `${cpuText(r.cpu)} (${pct(r.cpu, cpuCap)})`,
      `${cpuText(l.cpu)} (${pct(l.cpu, cpuCap)})`,
      `${memText(r.memory)} (${pct(r.memory, memCap)})`,
      `${memText(l.memory)} (${pct(l.memory, memCap)})`,
      humanDuration(state.time - p.metadata.creationTimestamp),
    );
  }
  w.line(0, 'Allocated resources:');
  w.line(1, '(Total limits may be over 100 percent, i.e., overcommitted.)');
  w.line(1, 'Resource', 'Requests', 'Limits');
  w.line(1, '--------', '--------', '------');
  w.line(
    1,
    'cpu',
    `${cpuText(cpuSum)} (${pct(cpuSum, cpuCap)})`,
    `${cpuText(cpuLim)} (${pct(cpuLim, cpuCap)})`,
  );
  w.line(
    1,
    'memory',
    `${memText(memSum)} (${pct(memSum, memCap)})`,
    `${memText(memLim)} (${pct(memLim, memCap)})`,
  );
  for (const r of ['ephemeral-storage', 'hugepages-1Gi', 'hugepages-2Mi']) w.line(1, r, '0 (0%)', '0 (0%)');
  writeEvents(w, state, node);
  return w.render();
}
