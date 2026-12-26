// Request routing model for Services: which pod serves a request. Like
// kube-proxy in iptables mode, each new connection picks a ready endpoint
// at random. The diagram's request dots and `curl`-style lesson helpers use it.

import { behaviourFor } from './images';
import { nextInt } from './rng';
import { getObject, listObjects } from './store';
import type { Pod, Service, SimState } from './types';

export type RouteResult =
  | { ok: true; service: Service; pod: Pod; podIP: string; port: number; response: string }
  | { ok: false; reason: 'no-service' | 'no-endpoints' | 'connection-refused'; message: string };

export interface ServiceTarget {
  service: Service;
  /** Ready endpoints: pod name + IP + port. */
  endpoints: { podName: string; ip: string; port: number; nodeName?: string }[];
}

export function serviceTargets(
  state: SimState,
  serviceName: string,
  namespace = 'default',
): ServiceTarget | undefined {
  const service = getObject(state, 'Service', serviceName, namespace);
  if (!service) return undefined;
  const ep = getObject(state, 'Endpoints', serviceName, namespace);
  const subset = ep?.subsets?.[0];
  const port = subset?.ports?.[0]?.port ?? 0;
  const endpoints = (subset?.addresses ?? []).map((a) => ({
    podName: a.targetRef?.name ?? a.ip,
    ip: a.ip,
    port,
    ...(a.nodeName ? { nodeName: a.nodeName } : {}),
  }));
  return { service, endpoints };
}

/** Pick an endpoint using a caller-supplied random number in [0,1) (keeps the UI's visual RNG separate). */
export function pickEndpoint<T>(endpoints: T[], random: number): T | undefined {
  if (endpoints.length === 0) return undefined;
  return endpoints[Math.min(endpoints.length - 1, Math.floor(random * endpoints.length))];
}

/** Resolve a DNS-ish host the way cluster DNS would: "web", "web.default", "web.default.svc.cluster.local". */
export function resolveServiceHost(
  host: string,
  namespace = 'default',
): { name: string; namespace: string } | undefined {
  const parts = host.split('.');
  if (parts.length === 1) return { name: parts[0]!, namespace };
  if (parts.length === 2) return { name: parts[0]!, namespace: parts[1]! };
  if (parts.length >= 3 && parts[2] === 'svc') return { name: parts[0]!, namespace: parts[1]! };
  return undefined;
}

/** Route one request to a Service using the sim's seeded RNG (mutates state.rng). */
export function routeRequest(state: SimState, host: string, namespace = 'default'): RouteResult {
  const resolved = resolveServiceHost(host, namespace);
  const byIP = listObjects(state, 'Service', 'all').find((s) => s.spec.clusterIP === host);
  const target = byIP
    ? serviceTargets(state, byIP.metadata.name, byIP.metadata.namespace)
    : resolved && serviceTargets(state, resolved.name, resolved.namespace);
  if (!target) return { ok: false, reason: 'no-service', message: `wget: bad address '${host}'` };
  if (target.endpoints.length === 0) {
    return {
      ok: false,
      reason: 'no-endpoints',
      message: `wget: can't connect to remote host (${target.service.spec.clusterIP}): Connection refused`,
    };
  }
  const ep = target.endpoints[nextInt(state.rng, target.endpoints.length)]!;
  const pod = getObject(state, 'Pod', ep.podName, target.service.metadata.namespace)!;
  const container = pod.spec.containers[0]!;
  const behaviour = behaviourFor(state, container);
  const listens = behaviour.listensOn
    ? behaviour.listensOn.includes(ep.port)
    : behaviour.response !== undefined;
  if (!listens) {
    return {
      ok: false,
      reason: 'connection-refused',
      message: `wget: can't connect to remote host (${target.service.spec.clusterIP}): Connection refused`,
    };
  }
  return {
    ok: true,
    service: target.service,
    pod,
    podIP: ep.ip,
    port: ep.port,
    response: behaviour.response ?? 'OK',
  };
}
