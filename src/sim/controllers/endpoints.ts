// Endpoints / EndpointSlice controllers: for every Service with a selector,
// list the IPs of matching pods. Ready pods serve traffic; not-ready ones
// are listed separately and get no requests.

import { logSim, refOf } from '../events';
import { isPodReady, isTerminating } from '../kinds/pod';
import { canonicalJson, randomSuffix, randomUid } from '../names';
import { matchesMap } from '../selectors';
import { getObject, listObjects, putObject, removeObject } from '../store';
import { toRfc3339 } from '../time';
import type {
  EndpointAddress,
  EndpointSlice,
  EndpointSliceEndpoint,
  Endpoints,
  EndpointSubset,
  Pod,
  Service,
  SimState,
} from '../types';

export const SERVICE_NAME_LABEL = 'kubernetes.io/service-name';

/** Resolve a Service port's targetPort against a pod (named ports look up containerPort names). */
export function resolveTargetPort(svcPort: Service['spec']['ports'][number], pod: Pod): number | undefined {
  const target = svcPort.targetPort ?? svcPort.port;
  if (typeof target === 'number') return target;
  if (/^\d+$/.test(target)) return Number(target);
  for (const c of pod.spec.containers) {
    const p = c.ports?.find((cp) => cp.name === target);
    if (p) return p.containerPort;
  }
  return undefined;
}

export function selectedPods(state: SimState, svc: Service): Pod[] {
  if (!svc.spec.selector) return [];
  return listObjects(state, 'Pod', svc.metadata.namespace ?? 'default').filter(
    (p) =>
      matchesMap(p.metadata.labels, svc.spec.selector) &&
      p.status.podIP &&
      p.status.phase !== 'Succeeded' &&
      p.status.phase !== 'Failed',
  );
}

function address(pod: Pod): EndpointAddress {
  return {
    ip: pod.status.podIP!,
    ...(pod.spec.nodeName ? { nodeName: pod.spec.nodeName } : {}),
    targetRef: {
      kind: 'Pod',
      name: pod.metadata.name,
      namespace: pod.metadata.namespace ?? 'default',
      uid: pod.metadata.uid,
    },
  };
}

/** Set by the real controllers to the time of the change that triggered the update. */
const TRIGGER_TIME = 'endpoints.kubernetes.io/last-change-trigger-time';

export function runEndpointsController(state: SimState): void {
  const services = listObjects(state, 'Service', 'all');
  const live = new Set(services.map((s) => `${s.metadata.namespace}/${s.metadata.name}`));

  // Remove Endpoints/EndpointSlices whose Service is gone.
  for (const ep of listObjects(state, 'Endpoints', 'all')) {
    if (!live.has(`${ep.metadata.namespace}/${ep.metadata.name}`)) removeObject(state, ep);
  }
  for (const slice of listObjects(state, 'EndpointSlice', 'all')) {
    const svc = slice.metadata.labels?.[SERVICE_NAME_LABEL];
    if (!svc || !live.has(`${slice.metadata.namespace}/${svc}`)) removeObject(state, slice);
  }

  for (const svc of services) {
    if (!svc.spec.selector || svc.metadata.name === 'kubernetes') continue;
    const ns = svc.metadata.namespace ?? 'default';
    const selected = selectedPods(state, svc);
    // Endpoints leave out terminating pods; EndpointSlices keep them, marked terminating.
    const pods = selected.filter((p) => !isTerminating(p));
    const subsets = endpointSubsets(svc, pods);
    const ready = subsets.flatMap((ss) => ss.addresses ?? []);
    const notReady = subsets.flatMap((ss) => ss.notReadyAddresses ?? []);

    let ep = getObject(state, 'Endpoints', svc.metadata.name, ns);
    const prevReady = ep?.subsets?.[0]?.addresses?.length ?? 0;
    if (!ep) {
      ep = {
        apiVersion: 'v1',
        kind: 'Endpoints',
        metadata: {
          name: svc.metadata.name,
          namespace: ns,
          uid: randomUid(state.rng),
          resourceVersion: '0',
          creationTimestamp: state.time,
          labels: { ...svc.metadata.labels, 'endpoints.kubernetes.io/managed-by': 'endpoint-controller' },
          annotations: { [TRIGGER_TIME]: toRfc3339(state.time) },
        },
        ...(subsets.length ? { subsets } : {}),
      } satisfies Endpoints;
      putObject(state, ep);
    } else if (canonicalJson(ep.subsets ?? []) !== canonicalJson(subsets)) {
      if (subsets.length) ep.subsets = subsets;
      else delete ep.subsets;
      ep.metadata.annotations = { ...ep.metadata.annotations, [TRIGGER_TIME]: toRfc3339(state.time) };
      putObject(state, ep);
    } else {
      syncSlice(state, svc, selected);
      continue;
    }
    if (prevReady !== ready.length || subsets.length === 0) {
      logSim(state, {
        component: 'endpoint-controller',
        reason: 'EndpointsUpdated',
        object: refOf(svc),
        message: `Endpoints ${svc.metadata.name}: ${ready.length} ready pod${ready.length === 1 ? '' : 's'}${notReady.length ? `, ${notReady.length} not ready` : ''}${ready.length === 0 ? ' (requests to this Service will fail)' : ''}`,
      });
    }
    syncSlice(state, svc, selected);
  }
}

/** A pod's ports for a Service; a port whose targetPort the pod can't resolve is skipped (FindPort). */
function podPorts(svc: Service, pod: Pod): { name?: string; port: number; protocol: string }[] {
  return svc.spec.ports.flatMap((sp) => {
    const port = resolveTargetPort(sp, pod);
    if (port === undefined) return [];
    return [{ ...(sp.name ? { name: sp.name } : {}), port, protocol: sp.protocol ?? 'TCP' }];
  });
}

/** Endpoints subsets: pods grouped by their resolved port set (endpoints.RepackSubsets). */
function endpointSubsets(svc: Service, pods: Pod[]): EndpointSubset[] {
  const groups = new Map<string, { ports: ReturnType<typeof podPorts>; ready: Pod[]; notReady: Pod[] }>();
  for (const pod of [...pods].sort(byIp)) {
    const ports = podPorts(svc, pod);
    if (!ports.length) continue;
    const key = canonicalJson(ports);
    const g = groups.get(key) ?? { ports, ready: [], notReady: [] };
    (isPodReady(pod) ? g.ready : g.notReady).push(pod);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({
    ...(g.ready.length ? { addresses: g.ready.map(address) } : {}),
    ...(g.notReady.length ? { notReadyAddresses: g.notReady.map(address) } : {}),
    ports: g.ports,
  }));
}

function byIp(a: Pod, b: Pod): number {
  const n = (p: Pod) =>
    p.status
      .podIP!.split('.')
      .map(Number)
      .reduce((acc, x) => acc * 256 + x, 0);
  return n(a) - n(b);
}

function syncSlice(state: SimState, svc: Service, pods: Pod[]): void {
  const ns = svc.metadata.namespace ?? 'default';
  const existing = listObjects(state, 'EndpointSlice', ns).find(
    (s) => s.metadata.labels?.[SERVICE_NAME_LABEL] === svc.metadata.name,
  );
  const sorted = [...pods].sort(byIp);
  const endpoints: EndpointSliceEndpoint[] = sorted.map((p) => {
    const terminating = isTerminating(p);
    return {
      addresses: [p.status.podIP!],
      conditions: { ready: isPodReady(p) && !terminating, serving: isPodReady(p), terminating },
      ...(p.spec.nodeName ? { nodeName: p.spec.nodeName } : {}),
      targetRef: { kind: 'Pod', name: p.metadata.name, namespace: ns, uid: p.metadata.uid },
    };
  });
  // Ports come from the first pod (all pods of one template resolve the same ports); unresolvable
  // targetPorts are left out, so a typo gives a slice with no ports.
  const ports = sorted[0]
    ? podPorts(svc, sorted[0]).map((p) => ({ name: p.name ?? '', port: p.port, protocol: p.protocol }))
    : svc.spec.ports.flatMap((sp) => {
        const port =
          typeof sp.targetPort === 'string' && !/^\d+$/.test(sp.targetPort)
            ? undefined
            : Number(sp.targetPort ?? sp.port);
        return port === undefined ? [] : [{ name: sp.name ?? '', port, protocol: sp.protocol ?? 'TCP' }];
      });
  if (existing) {
    if (
      canonicalJson(existing.endpoints) !== canonicalJson(endpoints) ||
      canonicalJson(existing.ports) !== canonicalJson(ports)
    ) {
      existing.endpoints = endpoints;
      existing.ports = ports;
      existing.metadata.generation = (existing.metadata.generation ?? 1) + 1;
      existing.metadata.annotations = {
        ...existing.metadata.annotations,
        [TRIGGER_TIME]: toRfc3339(state.time),
      };
      putObject(state, existing);
    }
    return;
  }
  const slice: EndpointSlice = {
    apiVersion: 'discovery.k8s.io/v1',
    kind: 'EndpointSlice',
    metadata: {
      name: `${svc.metadata.name}-${randomSuffix(state.rng)}`,
      generateName: `${svc.metadata.name}-`,
      namespace: ns,
      uid: randomUid(state.rng),
      resourceVersion: '0',
      creationTimestamp: state.time,
      generation: 1,
      annotations: { [TRIGGER_TIME]: toRfc3339(state.time) },
      labels: {
        'endpointslice.kubernetes.io/managed-by': 'endpointslice-controller.k8s.io',
        [SERVICE_NAME_LABEL]: svc.metadata.name,
        ...svc.metadata.labels,
      },
      ownerReferences: [
        {
          apiVersion: 'v1',
          kind: 'Service',
          name: svc.metadata.name,
          uid: svc.metadata.uid,
          controller: true,
          blockOwnerDeletion: true,
        },
      ],
    },
    addressType: 'IPv4',
    endpoints,
    ports,
  };
  putObject(state, slice);
}
