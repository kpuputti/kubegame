// Service defaults: ClusterIP allocation from 10.96.0.0/12 and NodePorts
// from 30000-32767, both from the seeded RNG so runs are reproducible.

import { nextInt } from '../rng';
import type { KubeObject, SimState } from '../types';

function usedClusterIPs(state: SimState): Set<string> {
  const used = new Set<string>();
  for (const o of Object.values(state.objects))
    if (o.kind === 'Service' && o.spec.clusterIP) used.add(o.spec.clusterIP);
  return used;
}

function usedNodePorts(state: SimState): Set<number> {
  const used = new Set<number>();
  for (const o of Object.values(state.objects)) {
    if (o.kind === 'Service') for (const p of o.spec.ports) if (p.nodePort) used.add(p.nodePort);
  }
  return used;
}

export function allocateClusterIP(state: SimState): string {
  const used = usedClusterIPs(state);
  for (;;) {
    // 10.96.0.0/16 is plenty and keeps IPs looking like a default kind/kubeadm cluster.
    const ip = `10.96.${nextInt(state.rng, 256)}.${1 + nextInt(state.rng, 254)}`;
    if (!used.has(ip) && ip !== '10.96.0.10') return ip;
  }
}

export function allocateNodePort(state: SimState): number {
  const used = usedNodePorts(state);
  for (;;) {
    const port = 30000 + nextInt(state.rng, 2768);
    if (!used.has(port)) return port;
  }
}

export function defaultService(state: SimState, obj: KubeObject): void {
  if (obj.kind !== 'Service') return;
  const s = obj.spec;
  s.type ??= 'ClusterIP';
  s.sessionAffinity ??= 'None';
  s.ipFamilies ??= ['IPv4'];
  s.ipFamilyPolicy ??= 'SingleStack';
  s.internalTrafficPolicy ??= 'Cluster';
  if (s.type === 'NodePort' || s.type === 'LoadBalancer') s.externalTrafficPolicy ??= 'Cluster';
  if (!s.clusterIP) s.clusterIP = allocateClusterIP(state);
  s.clusterIPs = [s.clusterIP];
  s.ports = s.ports.map((p) => ({
    ...p,
    protocol: p.protocol ?? 'TCP',
    targetPort: p.targetPort ?? p.port,
    ...(s.type === 'NodePort' || s.type === 'LoadBalancer'
      ? { nodePort: p.nodePort ?? allocateNodePort(state) }
      : {}),
  }));
  obj.status = { loadBalancer: {} };
}
