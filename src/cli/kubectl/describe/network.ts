import { formatLabels } from '../../../sim/selectors';
import { listObjects } from '../../../sim/store';
import type { Endpoints, Service, SimState } from '../../../sim/types';
import { firstThree } from '../printers/network';
import { annotationLines, DescribeWriter, labelLines, writeEvents } from './writer';

function sliceEndpoints(state: SimState, svc: Service, port: number | string | undefined): string {
  const slices = listObjects(state, 'EndpointSlice', svc.metadata.namespace).filter(
    (s) => s.metadata.labels?.['kubernetes.io/service-name'] === svc.metadata.name,
  );
  const list: string[] = [];
  for (const s of slices) {
    const p = s.ports.find((x) => x.port === port) ?? s.ports[0];
    for (const e of s.endpoints) {
      if (e.conditions.ready === false) continue;
      for (const a of e.addresses) list.push(p ? `${a}:${p.port}` : a);
    }
  }
  return firstThree(list);
}

export function describeService(state: SimState, svc: Service): string {
  const w = new DescribeWriter();
  const type = svc.spec.type ?? 'ClusterIP';
  w.line(0, 'Name:', svc.metadata.name);
  w.line(0, 'Namespace:', svc.metadata.namespace ?? 'default');
  w.list(0, 'Labels:', labelLines(svc.metadata.labels));
  w.list(0, 'Annotations:', annotationLines(svc.metadata.annotations));
  w.line(0, 'Selector:', formatLabels(svc.spec.selector));
  w.line(0, 'Type:', type);
  w.line(0, 'IP Family Policy:', svc.spec.ipFamilyPolicy ?? 'SingleStack');
  w.line(0, 'IP Families:', (svc.spec.ipFamilies ?? ['IPv4']).join(','));
  w.line(0, 'IP:', svc.spec.clusterIP ?? '');
  w.line(0, 'IPs:', (svc.spec.clusterIPs ?? [svc.spec.clusterIP ?? '']).join(','));
  for (const p of svc.spec.ports) {
    const proto = p.protocol ?? 'TCP';
    w.line(0, 'Port:', `${p.name || '<unset>'}  ${p.port}/${proto}`);
    w.line(0, 'TargetPort:', `${String(p.targetPort ?? p.port)}/${proto}`);
    if (p.nodePort) w.line(0, 'NodePort:', `${p.name || '<unset>'}  ${p.nodePort}/${proto}`);
    // targetPort decides which endpoint port the slice uses; slices carry the resolved number.
    w.line(
      0,
      'Endpoints:',
      sliceEndpoints(state, svc, typeof p.targetPort === 'number' ? p.targetPort : undefined),
    );
  }
  w.line(0, 'Session Affinity:', svc.spec.sessionAffinity ?? 'None');
  if (type === 'NodePort' || type === 'LoadBalancer') {
    w.line(0, 'External Traffic Policy:', svc.spec.externalTrafficPolicy ?? 'Cluster');
  }
  w.line(0, 'Internal Traffic Policy:', svc.spec.internalTrafficPolicy ?? 'Cluster');
  writeEvents(w, state, svc);
  return w.render();
}

export function describeEndpoints(state: SimState, ep: Endpoints): string {
  const w = new DescribeWriter();
  w.line(0, 'Name:', ep.metadata.name);
  w.line(0, 'Namespace:', ep.metadata.namespace ?? 'default');
  w.list(0, 'Labels:', labelLines(ep.metadata.labels));
  w.list(0, 'Annotations:', annotationLines(ep.metadata.annotations));
  w.line(0, 'Subsets:');
  for (const ss of ep.subsets ?? []) {
    const ips = (list: { ip: string }[] | undefined) =>
      list?.length ? list.map((a) => a.ip).join(',') : '<none>';
    w.line(1, 'Addresses:', ips(ss.addresses));
    w.line(1, 'NotReadyAddresses:', ips(ss.notReadyAddresses));
    if (ss.ports?.length) {
      w.line(1, 'Ports:');
      w.line(2, 'Name', 'Port', 'Protocol');
      w.line(2, '----', '----', '--------');
      for (const p of ss.ports) w.line(2, p.name || '<unset>', String(p.port), p.protocol);
    }
    w.blank();
  }
  writeEvents(w, state, ep);
  return w.render();
}
