// busybox `nslookup` and `wget` run inside simulated pods, answered from
// the cluster's Services, Endpoints and pods. Output formats match busybox
// 1.37 as seen on a kind cluster (fixtures/real/k8s/dns.txt and the checks
// listed in docs/SIMPLIFICATIONS.md).

import { resolveTargetPort } from './controllers/endpoints';
import { behaviourFor, envValue } from './images';
import { nextInt } from './rng';
import type { NetResolver, NetResult } from './shell';
import { getObject, listObjects } from './store';
import type { Pod, Service, SimState } from './types';

/** ClusterIP of the cluster DNS Service (kube-dns), as on kind. */
export const CLUSTER_DNS_IP = '10.96.0.10';
const CLUSTER_DOMAIN = 'cluster.local';
/** busybox wget's default network timeout (-T), in seconds. */
const WGET_DEFAULT_TIMEOUT = 900;
const SVC_FQDN = /^([a-z0-9]([-a-z0-9]*[a-z0-9])?)\.([a-z0-9]([-a-z0-9]*[a-z0-9])?)\.svc\.cluster\.local$/;

/** Network tools as seen from a pod in `namespace`. */
export function netResolverFor(state: SimState, namespace: string): NetResolver {
  return {
    nslookup: (args) => nslookup(state, namespace, args),
    wget: (args) => wget(state, namespace, args),
  };
}

/** IPs a cluster DNS name resolves to: the ClusterIP, or ready pod IPs for a headless Service. */
function lookupFqdn(state: SimState, fqdn: string): string[] {
  const m = SVC_FQDN.exec(fqdn.replace(/\.$/, ''));
  if (!m) return [];
  const svc = getObject(state, 'Service', m[1]!, m[3]!);
  if (!svc) return [];
  if (svc.spec.clusterIP && svc.spec.clusterIP !== 'None') return [svc.spec.clusterIP];
  const ep = getObject(state, 'Endpoints', svc.metadata.name, svc.metadata.namespace);
  return (ep?.subsets ?? []).flatMap((s) => (s.addresses ?? []).map((a) => a.ip));
}

function searchDomains(namespace: string): string[] {
  return [`${namespace}.svc.${CLUSTER_DOMAIN}`, `svc.${CLUSTER_DOMAIN}`, CLUSTER_DOMAIN];
}

function nslookup(state: SimState, namespace: string, args: string[]): NetResult {
  const host = args.find((a) => !a.startsWith('-'));
  if (!host) {
    return { lines: ['Usage: nslookup [-type=QUERY_TYPE] [-debug] HOST [DNS_SERVER]'], status: 1 };
  }
  const lines = ['Server:\t\t' + CLUSTER_DNS_IP, `Address:\t${CLUSTER_DNS_IP}:53`, ''];
  // busybox's nslookup only applies the search list to names without a dot,
  // and sends an A and an AAAA query for every candidate name.
  const candidates = host.includes('.')
    ? [host.replace(/\.$/, '')]
    : searchDomains(namespace).map((d) => `${host}.${d}`);
  const found: { name: string; ips: string[] }[] = [];
  let failed = false;
  for (const name of candidates) {
    const ips = lookupFqdn(state, name);
    if (ips.length) found.push({ name, ips });
    else {
      failed = true;
      lines.push(`** server can't find ${name}: NXDOMAIN`, '', `** server can't find ${name}: NXDOMAIN`, '');
    }
  }
  for (const { name, ips } of found) {
    // The empty AAAA answer prints just a blank line; then the A records.
    lines.push('', ...ips.flatMap((ip) => [`Name:\t${name}`, `Address: ${ip}`]), '');
  }
  return { lines, status: failed ? 1 : 0 };
}

interface WgetOptions {
  quiet: boolean;
  output?: string;
  timeout: number;
  url?: string;
}

function parseWget(args: string[]): WgetOptions {
  const o: WgetOptions = { quiet: false, timeout: WGET_DEFAULT_TIMEOUT };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (!a.startsWith('-') || a === '-') {
      o.url ??= a;
      continue;
    }
    // Short flags combine ("-qO-"); O and T take the rest of the word or the next word as value.
    for (let j = 1; j < a.length; j++) {
      const f = a[j]!;
      if (f === 'q') o.quiet = true;
      else if (f === 'O' || f === 'T') {
        const value = a.slice(j + 1) || args[++i] || '';
        if (f === 'O') o.output = value;
        else o.timeout = Number.parseFloat(value) || WGET_DEFAULT_TIMEOUT;
        break;
      }
    }
  }
  return o;
}

function parseUrl(url: string): { host: string; port: number; path: string } | undefined {
  const m = /^(?:(https?):\/\/)?([^/:]+)(?::(\d+))?(\/.*)?$/.exec(url);
  if (!m) return undefined;
  const port = m[3] ? Number(m[3]) : m[1] === 'https' ? 443 : 80;
  return { host: m[2]!, port, path: m[4] ?? '/' };
}

type Target =
  | { kind: 'pod'; pod: Pod; ip: string; port: number }
  | { kind: 'refused'; ip: string }
  | { kind: 'timeout' }
  | { kind: 'bad-address' };

/** Where a connection to host:port ends up (a Service is load-balanced to a ready endpoint like kube-proxy does). */
function connect(state: SimState, namespace: string, host: string, port: number): Target {
  const pod = (ip: string) => listObjects(state, 'Pod', 'all').find((p) => p.status.podIP === ip);
  const ipLike = /^\d+\.\d+\.\d+\.\d+$/.test(host);
  let svc: Service | undefined;
  if (ipLike) {
    svc = listObjects(state, 'Service', 'all').find((s) => s.spec.clusterIP === host);
    if (!svc) {
      const p = pod(host);
      return p ? { kind: 'pod', pod: p, ip: host, port } : { kind: 'timeout' };
    }
  } else {
    // The libc resolver applies the search list (ndots:5), so "web", "web.default" and the FQDN all work.
    const names =
      host.split('.').length < 6 ? [...searchDomains(namespace).map((d) => `${host}.${d}`), host] : [host];
    const ips = names.map((n) => lookupFqdn(state, n)).find((x) => x.length);
    if (!ips) return { kind: 'bad-address' };
    const ip = ips[0]!;
    svc = listObjects(state, 'Service', 'all').find((s) => s.spec.clusterIP === ip);
    if (!svc) {
      const p = pod(ip);
      return p ? { kind: 'pod', pod: p, ip, port } : { kind: 'timeout' };
    }
  }
  const sp = svc.spec.ports.find((p) => p.port === port);
  const clusterIP = svc.spec.clusterIP ?? '';
  if (!sp) return { kind: 'timeout' };
  const ep = getObject(state, 'Endpoints', svc.metadata.name, svc.metadata.namespace);
  const addresses = (ep?.subsets ?? []).flatMap((s) => s.addresses ?? []);
  if (addresses.length === 0) return { kind: 'refused', ip: clusterIP };
  const chosen = addresses[nextInt(state.rng, addresses.length)]!;
  const target = chosen.targetRef && getObject(state, 'Pod', chosen.targetRef.name, svc.metadata.namespace);
  if (!target) return { kind: 'refused', ip: clusterIP };
  const targetPort = resolveTargetPort(sp, target);
  if (targetPort === undefined) return { kind: 'refused', ip: clusterIP };
  return { kind: 'pod', pod: target, ip: clusterIP, port: targetPort };
}

/** An HTTP answer from an app, or a refused connection. */
export type AppAnswer = { status: number; body: string } | 'refused';

const STATUS_TEXT: Record<number, string> = { 404: 'Not Found', 502: 'Bad Gateway' };

/**
 * What the app in `pod` answers to an HTTP request on `port` for `path`.
 * An app with an `upstream` calls the URL in its environment first (one hop
 * deep), and answers 502 when that call fails.
 */
export function appAnswer(state: SimState, pod: Pod, port: number, path: string, depth = 0): AppAnswer {
  const running = pod.status.containerStatuses?.some((cs) => cs.state.running);
  const container = pod.spec.containers[0];
  // Status still says running on a powered-off node, but nothing there answers.
  const nodeUp = !pod.spec.nodeName || state.nodeRuntime[pod.spec.nodeName]?.up !== false;
  if (!running || !container || !nodeUp) return 'refused';
  const app = behaviourFor(state, container);
  const listens = app.listensOn ? app.listensOn.includes(port) : app.response !== undefined;
  if (!listens) return 'refused';
  if (app.servesPaths && !app.servesPaths.includes(path)) return { status: 404, body: '' };
  const body = app.response ?? 'OK';
  if (!app.upstream || depth > 0) return { status: 200, body };
  const url = envValue(container.env, app.upstream.env) ?? '';
  const failed = { status: 502, body: app.upstream.failure.replaceAll('${URL}', url) };
  const parsed = parseUrl(url);
  if (!parsed) return failed;
  const target = connect(state, pod.metadata.namespace ?? 'default', parsed.host, parsed.port);
  if (target.kind !== 'pod') return failed;
  const answer = appAnswer(state, target.pod, target.port, parsed.path, depth + 1);
  const ok =
    answer !== 'refused' &&
    answer.status === 200 &&
    (app.upstream.expects === undefined || answer.body.includes(app.upstream.expects));
  return ok ? { status: 200, body } : failed;
}

/** A copy of `state` with its own RNG, so a check can follow requests without changing the sim. */
function probeCopy(state: SimState): SimState {
  return { ...state, rng: [...state.rng] };
}

/** What the app in `pod` answers on `port`, without changing `state` (for checks such as puzzle goals). */
export function probeApp(state: SimState, pod: Pod, port: number, path = '/'): AppAnswer {
  return appAnswer(probeCopy(state), pod, port, path);
}

/**
 * What each ready endpoint of `svc` answers on the Service's first port. No
 * load balancing: every endpoint is asked once. Doesn't change `state`.
 */
export function endpointAnswers(
  state: SimState,
  svc: Service,
  path = '/',
): { pod: Pod; answer: AppAnswer }[] {
  const sp = svc.spec.ports[0];
  if (!sp) return [];
  const ep = getObject(state, 'Endpoints', svc.metadata.name, svc.metadata.namespace);
  const probe = probeCopy(state);
  return (ep?.subsets ?? [])
    .flatMap((s) => s.addresses ?? [])
    .flatMap((a) => {
      const pod = a.targetRef && getObject(state, 'Pod', a.targetRef.name, svc.metadata.namespace);
      if (!pod) return [];
      const port = resolveTargetPort(sp, pod);
      return [{ pod, answer: port === undefined ? ('refused' as const) : appAnswer(probe, pod, port, path) }];
    });
}

export type OutsideAnswer = AppAnswer | 'no-route';

/**
 * A request from outside the cluster (the learner's terminal) to `ip:port`.
 * Only a node's InternalIP with a NodePort Service's port reaches anything:
 * kube-proxy sends it to one of the Service's ready endpoints.
 */
export function outsideRequest(state: SimState, ip: string, port: number, path: string): OutsideAnswer {
  const node = listObjects(state, 'Node').find((n) =>
    n.status.addresses?.some((a) => a.type === 'InternalIP' && a.address === ip),
  );
  if (!node) return 'no-route';
  // A powered-off node answers nothing: curl fails at once (fixtures/real/notes/launch-day-checks.txt).
  if (!state.nodeRuntime[node.metadata.name]?.up) return 'refused';
  const svc = listObjects(state, 'Service', 'all').find(
    (s) => s.spec.type === 'NodePort' && s.spec.ports.some((p) => p.nodePort === port),
  );
  const sp = svc?.spec.ports.find((p) => p.nodePort === port);
  if (!svc || !sp) return 'refused';
  const ep = getObject(state, 'Endpoints', svc.metadata.name, svc.metadata.namespace);
  const addresses = (ep?.subsets ?? []).flatMap((s) => s.addresses ?? []);
  if (addresses.length === 0) return 'refused';
  const chosen = addresses[nextInt(state.rng, addresses.length)]!;
  const target = chosen.targetRef && getObject(state, 'Pod', chosen.targetRef.name, svc.metadata.namespace);
  if (!target) return 'refused';
  const targetPort = resolveTargetPort(sp, target);
  if (targetPort === undefined) return 'refused';
  return appAnswer(state, target, targetPort, path);
}

function progressLine(name: string, bytes: number): string {
  // busybox: "%-20.20s%4u%% |" then the bar and the size.
  return `${name.padEnd(20).slice(0, 20)} 100% |${'*'.repeat(32)}| ${String(bytes).padStart(5)}  0:00:00 ETA`;
}

function wget(state: SimState, namespace: string, args: string[]): NetResult {
  const o = parseWget(args);
  if (!o.url) return { lines: ['wget: missing URL'], status: 1 };
  const url = parseUrl(o.url);
  if (!url) return { lines: [`wget: bad address '${o.url}'`], status: 1 };
  const target = connect(state, namespace, url.host, url.port);
  if (target.kind === 'bad-address') return { lines: [`wget: bad address '${url.host}'`], status: 1 };
  if (target.kind === 'timeout')
    return { lines: ['wget: download timed out'], status: 1, seconds: o.timeout };
  const refused = (ip: string) => ({
    lines: [`wget: can't connect to remote host (${ip}): Connection refused`],
    status: 1,
  });
  if (target.kind === 'refused') return refused(target.ip);
  const answer = appAnswer(state, target.pod, target.port, url.path);
  if (answer === 'refused') return refused(target.ip);
  if (answer.status !== 200) {
    const text = STATUS_TEXT[answer.status] ?? '';
    return { lines: [`wget: server returned error: HTTP/1.1 ${answer.status} ${text}`.trimEnd()], status: 1 };
  }
  const body = answer.body;
  const bodyLines = body.replace(/\n$/, '').split('\n');
  const connecting = `Connecting to ${url.host} (${target.ip}:${url.port})`;
  if (o.output === '-') {
    if (o.quiet) return { lines: bodyLines, status: 0 };
    return {
      lines: [
        connecting,
        'writing to stdout',
        progressLine('-', body.length),
        'written to stdout',
        ...bodyLines,
      ],
      status: 0,
    };
  }
  const file = o.output ?? (url.path.split('/').pop() || 'index.html');
  if (o.quiet) return { lines: [], status: 0 };
  return {
    lines: [connecting, `saving to '${file}'`, progressLine(file, body.length), `'${file}' saved`],
    status: 0,
  };
}
