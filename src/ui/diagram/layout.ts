// Pure layout for the cluster diagram: where every node panel, pod chip,
// owner outline and Service box goes, in SVG user units. Kept free of React
// so it can be unit tested and stays cheap at 30+ pods.

import { podSummary } from '../../cli/kubectl/podStatus';
import { hashString } from '../../sim/rng';
import { getObject, listObjects } from '../../sim/store';
import type { Node, Pod, SimState } from '../../sim/types';
import { controllerOf } from '../../sim/controllers/replicaset';
import { isTerminating } from '../../sim/kinds/pod';

export type Tone = 'ok' | 'warn' | 'err' | 'info' | 'muted';

export interface PodView {
  uid: string;
  name: string;
  /** Short label: the generated suffix for workload pods, else the name. */
  label: string;
  status: string;
  ready: string;
  restarts: number;
  tone: Tone;
  terminating: boolean;
  ownerKey?: string;
  hue: number;
  nodeName?: string;
  x: number;
  y: number;
}

export interface NodeView {
  name: string;
  ready: boolean;
  /** False after a "kill node" fault: the machine is off, whatever the API still says. */
  powered: boolean;
  role: 'control-plane' | 'worker';
  podCount: number;
  capacity: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GroupView {
  key: string;
  /** ReplicaSet (or bare owner) name shown on the outline. */
  label: string;
  hue: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ServiceView {
  name: string;
  type: string;
  clusterIP: string;
  ports: string;
  /** NodePort numbers ("31321"), empty for other types. */
  nodePorts: string;
  /** UIDs of pods behind the Service that are ready to take requests. */
  endpoints: string[];
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface OwnerView {
  key: string;
  /** Deployment name, or the ReplicaSet name for a bare ReplicaSet. */
  label: string;
  kind: 'Deployment' | 'ReplicaSet';
  hue: number;
  desired: number;
  ready: number;
}

export interface DiagramModel {
  width: number;
  height: number;
  nodes: NodeView[];
  pods: PodView[];
  groups: GroupView[];
  services: ServiceView[];
  owners: OwnerView[];
  /** Area for pods no node has taken yet (present only when there are some). */
  pending?: { x: number; y: number; w: number; h: number };
}

export const POD_W = 128;
export const POD_H = 40;
const GAP = 8;
const NODE_PAD = 12;
const NODE_HEADER = 44;
const NODE_GAP = 20;
const COLS = 2;
const NODES_PER_ROW = 4;
const GROUP_PAD = 6;
const GROUP_LABEL = 16;
const SERVICE_W = 184;
const SERVICE_H = 58;
const SERVICE_ROW_H = SERVICE_H + 56;
const NODE_PORT_LINE = 16;
const PENDING_LABEL = 24;
const MARGIN = 16;
const NODE_W = COLS * POD_W + (COLS - 1) * GAP + 2 * NODE_PAD + 2 * GROUP_PAD;

/** Hues for owner outlines; status colours stay reserved for pod health. */
const OWNER_HUES = [205, 268, 172, 320, 32, 90, 240, 145];

export function ownerHue(key: string): number {
  return OWNER_HUES[hashString(key) % OWNER_HUES.length]!;
}

export function podTone(status: string, ready: string, terminating: boolean): Tone {
  if (terminating) return 'muted';
  if (/BackOff|Err|Error|Failed|Invalid|OOMKilled|Unknown|ExitCode/.test(status)) return 'err';
  if (status === 'Running') {
    const [a, b] = ready.split('/');
    return a === b ? 'ok' : 'warn';
  }
  if (status === 'Completed' || status === 'Succeeded') return 'muted';
  return 'info';
}

/** The Deployment (or ReplicaSet) a pod belongs to, and its ReplicaSet. */
function ownerOf(state: SimState, pod: Pod): { key: string; rs?: string } | undefined {
  const ref = controllerOf(pod);
  if (!ref || ref.kind !== 'ReplicaSet') return undefined;
  const rs = getObject(state, 'ReplicaSet', ref.name, pod.metadata.namespace ?? 'default');
  const dep = rs && controllerOf(rs);
  return {
    key: dep?.kind === 'Deployment' ? `Deployment/${dep.name}` : `ReplicaSet/${ref.name}`,
    rs: ref.name,
  };
}

function podLabel(pod: Pod, rsName: string | undefined): string {
  if (rsName && pod.metadata.name.startsWith(`${rsName}-`)) {
    const dep = rsName.replace(/-[a-z0-9]+$/, '');
    return `${dep}-…${pod.metadata.name.slice(rsName.length + 1)}`;
  }
  return pod.metadata.name;
}

function nodeReady(node: Node): boolean {
  return node.status.conditions?.find((c) => c.type === 'Ready')?.status === 'True';
}

function podView(state: SimState, pod: Pod): Omit<PodView, 'x' | 'y'> {
  const summary = podSummary(pod, state.time);
  const terminating = isTerminating(pod);
  const status = terminating ? 'Terminating' : summary.status;
  const owner = ownerOf(state, pod);
  return {
    uid: pod.metadata.uid,
    name: pod.metadata.name,
    label: podLabel(pod, owner?.rs),
    status,
    ready: summary.ready,
    restarts: Number.parseInt(summary.restarts, 10) || 0,
    tone: podTone(status, summary.ready, terminating),
    terminating,
    ...(owner ? { ownerKey: owner.key } : {}),
    hue: owner ? ownerHue(owner.key) : 0,
    ...(pod.spec.nodeName ? { nodeName: pod.spec.nodeName } : {}),
  };
}

const byCreation = (a: Pod, b: Pod) =>
  a.metadata.creationTimestamp - b.metadata.creationTimestamp || (a.metadata.name < b.metadata.name ? -1 : 1);

/** Lay out the pods of one node: each ReplicaSet gets its own rows inside an outline. */
function layoutNodePods(
  state: SimState,
  pods: Pod[],
  originX: number,
  originY: number,
  outPods: PodView[],
  outGroups: GroupView[],
): number {
  const groups = new Map<string, Pod[]>();
  for (const p of [...pods].sort(byCreation)) {
    const key = ownerOf(state, p)?.rs ?? '';
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  // Workload groups first (by name), bare pods last.
  const keys = [...groups.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)));
  let y = originY;
  for (const key of keys) {
    const list = groups.get(key)!;
    const rows = Math.ceil(list.length / COLS);
    const top = y;
    const inner = key ? GROUP_LABEL : 0;
    list.forEach((p, i) => {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      outPods.push({
        ...podView(state, p),
        x: originX + GROUP_PAD + col * (POD_W + GAP),
        y: top + inner + GROUP_PAD + row * (POD_H + GAP),
      });
    });
    const h = inner + 2 * GROUP_PAD + rows * POD_H + (rows - 1) * GAP;
    if (key) {
      const ownerKey = ownerOf(state, list[0]!)!.key;
      outGroups.push({
        key: `${originX}:${key}`,
        label: key,
        hue: ownerHue(ownerKey),
        x: originX,
        y: top,
        w: NODE_W - 2 * NODE_PAD,
        h,
      });
    }
    y += h + GAP;
  }
  return y - originY;
}

export function layoutCluster(state: SimState): DiagramModel {
  const nodes = listObjects(state, 'Node').sort((a, b) => a.metadata.name.localeCompare(b.metadata.name));
  const allPods = listObjects(state, 'Pod', 'all');
  const services = listObjects(state, 'Service', 'all').filter((s) => s.metadata.name !== 'kubernetes');
  const pods: PodView[] = [];
  const groups: GroupView[] = [];

  let y = MARGIN;
  // Services along the top.
  const serviceViews: ServiceView[] = [];
  if (services.length) {
    const nodeRowWidth = Math.min(nodes.length, NODES_PER_ROW) * (NODE_W + NODE_GAP) - NODE_GAP;
    const total = services.length * (SERVICE_W + NODE_GAP) - NODE_GAP;
    let x = MARGIN + Math.max(0, (nodeRowWidth - total) / 2);
    let extra = 0;
    for (const svc of services) {
      const ep = getObject(state, 'Endpoints', svc.metadata.name, svc.metadata.namespace ?? 'default');
      const endpoints = (ep?.subsets ?? []).flatMap((s) =>
        (s.addresses ?? []).map((a) => a.targetRef?.uid ?? ''),
      );
      const nodePorts = svc.spec.ports.flatMap((p) => (p.nodePort ? [String(p.nodePort)] : [])).join(',');
      // A NodePort Service gets one more line for its node port.
      const h = nodePorts ? SERVICE_H + NODE_PORT_LINE : SERVICE_H;
      extra = Math.max(extra, h - SERVICE_H);
      serviceViews.push({
        name: svc.metadata.name,
        type: svc.spec.type ?? 'ClusterIP',
        clusterIP: svc.spec.clusterIP ?? '',
        ports: svc.spec.ports.map((p) => String(p.port)).join(','),
        nodePorts,
        endpoints: endpoints.filter(Boolean),
        x,
        y,
        w: SERVICE_W,
        h,
      });
      x += SERVICE_W + NODE_GAP;
    }
    y += SERVICE_ROW_H + extra;
  }

  // Pods no node has taken yet.
  const unscheduled = allPods.filter((p) => !p.spec.nodeName).sort(byCreation);
  let pending: DiagramModel['pending'];
  if (unscheduled.length) {
    const perRow = Math.max(
      COLS,
      Math.floor(
        (Math.min(nodes.length || 1, NODES_PER_ROW) * (NODE_W + NODE_GAP) - NODE_GAP) / (POD_W + GAP),
      ),
    );
    const rows = Math.ceil(unscheduled.length / perRow);
    unscheduled.forEach((p, i) => {
      pods.push({
        ...podView(state, p),
        x: MARGIN + NODE_PAD + (i % perRow) * (POD_W + GAP),
        y: y + PENDING_LABEL + Math.floor(i / perRow) * (POD_H + GAP),
      });
    });
    const h = PENDING_LABEL + rows * (POD_H + GAP) + NODE_PAD;
    pending = { x: MARGIN, y, w: perRow * (POD_W + GAP) - GAP + 2 * NODE_PAD, h };
    y += h + NODE_GAP;
  }

  // Node panels in rows; every node in a row has the same height.
  const nodeViews: NodeView[] = [];
  for (let r = 0; r * NODES_PER_ROW < nodes.length; r++) {
    const rowNodes = nodes.slice(r * NODES_PER_ROW, (r + 1) * NODES_PER_ROW);
    let rowH = NODE_HEADER + NODE_PAD + 3 * (POD_H + GAP);
    const startIndex = nodeViews.length;
    rowNodes.forEach((node, i) => {
      const x = MARGIN + i * (NODE_W + NODE_GAP);
      const onNode = allPods.filter((p) => p.spec.nodeName === node.metadata.name);
      const used = layoutNodePods(state, onNode, x + NODE_PAD, y + NODE_HEADER, pods, groups);
      rowH = Math.max(rowH, NODE_HEADER + used + NODE_PAD);
      nodeViews.push({
        name: node.metadata.name,
        ready: nodeReady(node),
        powered: state.nodeRuntime[node.metadata.name]?.up ?? true,
        role:
          node.metadata.labels?.['node-role.kubernetes.io/control-plane'] !== undefined
            ? 'control-plane'
            : 'worker',
        podCount: onNode.filter((p) => p.status.phase !== 'Succeeded' && p.status.phase !== 'Failed').length,
        capacity: Number(node.status.allocatable.pods),
        x,
        y,
        w: NODE_W,
        h: 0,
      });
    });
    for (let i = startIndex; i < nodeViews.length; i++) nodeViews[i]!.h = rowH;
    y += rowH + NODE_GAP;
  }

  const owners = ownerViews(state);
  const width =
    2 * MARGIN +
    Math.max(
      Math.min(Math.max(nodes.length, 1), NODES_PER_ROW) * (NODE_W + NODE_GAP) - NODE_GAP,
      serviceViews.length * (SERVICE_W + NODE_GAP) - NODE_GAP,
      pending?.w ?? 0,
    );
  return {
    width,
    height: y - NODE_GAP + MARGIN,
    nodes: nodeViews,
    pods,
    groups,
    services: serviceViews,
    owners,
    ...(pending ? { pending } : {}),
  };
}

function ownerViews(state: SimState): OwnerView[] {
  const out: OwnerView[] = [];
  for (const d of listObjects(state, 'Deployment', 'all')) {
    const key = `Deployment/${d.metadata.name}`;
    out.push({
      key,
      label: d.metadata.name,
      kind: 'Deployment',
      hue: ownerHue(key),
      desired: d.spec.replicas ?? 1,
      ready: d.status.readyReplicas ?? 0,
    });
  }
  for (const rs of listObjects(state, 'ReplicaSet', 'all')) {
    if (controllerOf(rs)) continue;
    const key = `ReplicaSet/${rs.metadata.name}`;
    out.push({
      key,
      label: rs.metadata.name,
      kind: 'ReplicaSet',
      hue: ownerHue(key),
      desired: rs.spec.replicas ?? 1,
      ready: rs.status.readyReplicas ?? 0,
    });
  }
  return out;
}
