import { formatLabels } from '../../../sim/selectors';
import type { EndpointSlice, Endpoints, Service } from '../../../sim/types';
import { age, type TablePrinter } from './types';

/** "80/TCP", "80:31724/TCP", joined with commas. */
export function servicePorts(s: Service): string {
  if (!s.spec.ports.length) return '<none>';
  return s.spec.ports
    .map((p) => `${p.port}${p.nodePort ? `:${p.nodePort}` : ''}/${p.protocol ?? 'TCP'}`)
    .join(',');
}

/** At most three entries, then " + N more..." (kubectl's formatEndpoints). */
export function firstThree(list: string[]): string {
  if (list.length <= 3) return list.join(',');
  return `${list.slice(0, 3).join(',')} + ${list.length - 3} more...`;
}

export function endpointsList(ep: Endpoints): string {
  if (!ep.subsets?.length) return '<none>';
  const list: string[] = [];
  for (const ss of ep.subsets) {
    const addrs = ss.addresses ?? [];
    if (!ss.ports?.length) list.push(...addrs.map((a) => a.ip));
    else for (const p of ss.ports) list.push(...addrs.map((a) => `${a.ip}:${p.port}`));
  }
  return firstThree(list);
}

export const servicePrinter: TablePrinter<Service> = {
  headers: ['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE'],
  wideHeaders: ['SELECTOR'],
  row: (s, state) => [
    s.metadata.name,
    s.spec.type ?? 'ClusterIP',
    s.spec.clusterIP ?? '<none>',
    s.spec.type === 'LoadBalancer' ? '<pending>' : '<none>',
    servicePorts(s),
    age(state, s.metadata.creationTimestamp),
  ],
  wideRow: (s) => [formatLabels(s.spec.selector)],
};

export const endpointsPrinter: TablePrinter<Endpoints> = {
  headers: ['NAME', 'ENDPOINTS', 'AGE'],
  wideHeaders: [],
  row: (ep, state) => [ep.metadata.name, endpointsList(ep), age(state, ep.metadata.creationTimestamp)],
  wideRow: () => [],
};

export const endpointSlicePrinter: TablePrinter<EndpointSlice> = {
  headers: ['NAME', 'ADDRESSTYPE', 'PORTS', 'ENDPOINTS', 'AGE'],
  wideHeaders: [],
  row: (es, state) => {
    const addrs = es.endpoints.flatMap((e) => e.addresses);
    return [
      es.metadata.name,
      es.addressType,
      es.ports.length ? es.ports.map((p) => String(p.port)).join(',') : '<unset>',
      addrs.length ? firstThree(addrs) : '<unset>',
      age(state, es.metadata.creationTimestamp),
    ];
  },
  wideRow: () => [],
};

export const ENDPOINTS_DEPRECATION =
  'Warning: v1 Endpoints is deprecated in v1.33+; use discovery.k8s.io/v1 EndpointSlice';
