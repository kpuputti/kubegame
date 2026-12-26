// Imperative generators: kubectl run, create deployment, create service, expose.

import { createObject } from '../../../sim/api/objects';
import { objectFromManifest } from '../../../sim/api/manifest';
import { kindInfo, objectName, type KindInfo } from '../../../sim/kinds/registry';
import { getObject } from '../../../sim/store';
import { arr, bool, int, str } from '../../flags';
import { notSupported } from '../../types';
import type { Kctx } from '../context';
import { KubectlError, parse, resolveKind } from '../context';
import { toYamlText, toJsonText, type JsonObject } from '../serialize';
import { outputFormat } from './get';
import { runCreateFromFiles } from './apply';
import { runAttached } from './runAttach';
import { defaultCommandIsShell } from '../../../sim/shell';

type Manifest = JsonObject;

const DRY_RUN = { name: 'dry-run', type: 'string' as const };
const OUTPUT = { name: 'output', short: 'o', type: 'string' as const };

function dryRunMode(v: string | undefined): 'none' | 'client' {
  if (v === undefined || v === 'none') return 'none';
  if (v === 'client') return 'client';
  if (v === 'server') throw new KubectlError(notSupported('--dry-run=server'));
  throw new KubectlError(`error: Invalid dry-run value (${v}). Must be "none", "server", or "client".`);
}

/** Create (or dry-run print) a generated object. */
function submit(
  ctx: Kctx,
  info: KindInfo,
  manifest: Manifest,
  opts: {
    dryRun: 'none' | 'client';
    output: string | undefined;
    alreadyExists?: (msg: string) => string;
    verb?: string;
  },
): number {
  const format = outputFormat(opts.output, ['yaml', 'json', 'name']);
  const name = String((manifest.metadata as JsonObject).name);
  if (opts.dryRun === 'client') {
    if (format === 'yaml') ctx.out(toYamlText(manifest).trimEnd());
    else if (format === 'json') ctx.out(toJsonText(manifest).trimEnd());
    else if (format === 'name') ctx.out(objectName(info, name));
    else ctx.out(`${objectName(info, name)} ${opts.verb ?? 'created'} (dry run)`);
    return 0;
  }
  ctx.call('create', info.kind, name);
  const r = createObject(ctx.state, objectFromManifest(info, manifest, ctx.namespace));
  if (!r.ok) {
    const msg =
      r.error.code === 'AlreadyExists' && opts.alreadyExists
        ? opts.alreadyExists(r.error.message)
        : r.error.message;
    throw new KubectlError(msg);
  }
  if (format === 'name') ctx.out(objectName(info, name));
  else if (format === 'yaml' || format === 'json') {
    throw new KubectlError(
      notSupported('-o yaml/json when creating objects (use kubectl get after creating)'),
    );
  } else ctx.out(`${objectName(info, name)} ${opts.verb ?? 'created'}`);
  return 0;
}

function parseLabels(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of s.split(',').filter(Boolean)) {
    const [k, ...v] = part.split('=');
    if (!k || !v.length) throw new KubectlError(`error: invalid label spec: ${part}`);
    out[k] = v.join('=');
  }
  return out;
}

function parseEnv(list: string[]): { name: string; value: string }[] {
  return list.map((e) => {
    const i = e.indexOf('=');
    if (i <= 0) throw new KubectlError(`error: invalid env: ${e}`);
    return { name: e.slice(0, i), value: e.slice(i + 1) };
  });
}

/** Container name kubectl derives from an image: "nginx:1.27" → "nginx", "ghcr.io/a/b:1" → "b". */
export function containerNameFromImage(image: string): string {
  const noDigest = image.split('@')[0]!;
  const last = noDigest.split('/').pop()!;
  return last.split(':')[0]!.replace(/[^a-z0-9-]/g, '-');
}

export function runRun(ctx: Kctx, words: string[]): number {
  const { flags, args, rest } = parse(
    ctx,
    words,
    [
      { name: 'image', type: 'string' },
      { name: 'labels', short: 'l', type: 'string' },
      { name: 'port', type: 'string' },
      { name: 'restart', type: 'string' },
      { name: 'env', type: 'stringArray' },
      { name: 'command', type: 'bool' },
      { name: 'image-pull-policy', type: 'string' },
      DRY_RUN,
      OUTPUT,
      { name: 'rm', type: 'bool' },
      { name: 'stdin', short: 'i', type: 'bool' },
      { name: 'tty', short: 't', type: 'bool' },
      { name: 'attach', type: 'bool' },
      { name: 'expose', type: 'bool', unsupported: true },
      { name: 'overrides', type: 'string', unsupported: true },
      { name: 'annotations', type: 'stringArray', unsupported: true },
    ],
    'run',
  );
  const image = str(flags, 'image');
  if (!args.length) {
    if (!image) throw new KubectlError('error: required flag(s) "image" not set');
    throw new KubectlError(`error: NAME is required for run\nSee 'kubectl run -h' for help and examples`);
  }
  if (!image) throw new KubectlError('error: required flag(s) "image" not set');
  const name = args[0]!;
  const extraArgs = [...args.slice(1), ...rest];
  const restart = str(flags, 'restart') ?? 'Always';
  if (!['Always', 'OnFailure', 'Never'].includes(restart)) {
    throw new KubectlError(`error: invalid restart policy: ${restart}`);
  }
  const stdin = bool(flags, 'stdin');
  const tty = bool(flags, 'tty');
  const attach = flags.attach === undefined ? stdin || tty : bool(flags, 'attach');
  const remove = bool(flags, 'rm');
  if (tty && !stdin)
    throw new KubectlError('error: -i/--stdin is required for containers with -t/--tty=true');
  if (attach && str(flags, 'dry-run') !== undefined && str(flags, 'dry-run') !== 'none') {
    throw new KubectlError(
      "error: --dry-run=[server|client] can't be used with attached containers options (--attach, --stdin, or --tty)",
    );
  }
  if (remove && !attach) throw new KubectlError('error: --rm should only be used for attached containers');
  if (tty && isInteractiveShell(image, extraArgs)) {
    throw new KubectlError(
      `kubegame: interactive shells inside pods aren't simulated. Give the command to run after --, for example: kubectl run ${name} --image=${image} --restart=Never --rm -it -- nslookup kubernetes.default.svc.cluster.local`,
    );
  }
  const container: JsonObject = { image, name };
  if (extraArgs.length) container[bool(flags, 'command') ? 'command' : 'args'] = extraArgs;
  const env = arr(flags, 'env');
  if (env.length) container.env = parseEnv(env);
  const pullPolicy = str(flags, 'image-pull-policy');
  if (pullPolicy) container.imagePullPolicy = pullPolicy;
  const port = str(flags, 'port');
  if (port !== undefined) {
    const n = Number(port);
    if (!Number.isInteger(n)) throw new KubectlError(`error: invalid port: ${port}`);
    container.ports = [{ containerPort: n }];
  }
  container.resources = {};
  const labels = str(flags, 'labels');
  const manifest: Manifest = {
    apiVersion: 'v1',
    kind: 'Pod',
    metadata: { labels: labels ? parseLabels(labels) : { run: name }, name },
    spec: { containers: [container], dnsPolicy: 'ClusterFirst', restartPolicy: restart },
    status: {},
  };
  if (attach) {
    ctx.call('create', 'Pod', name);
    const r = createObject(ctx.state, objectFromManifest(kindInfo('Pod')!, manifest, ctx.namespace));
    if (!r.ok) throw new KubectlError(r.error.message);
    return runAttached(ctx, name, remove);
  }
  return submit(ctx, kindInfo('Pod')!, manifest, {
    dryRun: dryRunMode(str(flags, 'dry-run')),
    output: str(flags, 'output'),
  });
}

/** `-it` with no command on a shell image, or with just `sh`/`bash`, asks for a live shell. */
function isInteractiveShell(image: string, argv: string[]): boolean {
  if (argv.length === 0) return defaultCommandIsShell(image);
  return argv.length === 1 && /^(\/bin\/)?(sh|bash|ash)$/.test(argv[0]!);
}

export function runCreate(ctx: Kctx, words: string[]): number {
  const sub = words[0] !== undefined && !words[0].startsWith('-') ? words[0] : undefined;
  const rest = words.slice(1);
  switch (sub) {
    case undefined:
      return runCreateFromFiles(ctx, words);
    case 'deployment':
    case 'deploy':
      return createDeployment(ctx, rest);
    case 'service':
    case 'svc':
      return createService(ctx, rest);
    default:
      throw new KubectlError(notSupported(`kubectl create ${sub}`));
  }
}

function createDeployment(ctx: Kctx, words: string[]): number {
  const { flags, args } = parse(
    ctx,
    words,
    [
      { name: 'image', type: 'stringArray' },
      { name: 'replicas', short: 'r', type: 'int' },
      { name: 'port', type: 'int' },
      DRY_RUN,
      OUTPUT,
    ],
    'create deployment',
  );
  const images = arr(flags, 'image');
  if (!images.length) throw new KubectlError('error: required flag(s) "image" not set');
  const name = args[0];
  if (!name)
    throw new KubectlError(
      `error: NAME is required for deployment\nSee 'kubectl create deployment -h' for help and examples`,
    );
  const port = int(flags, 'port');
  const containers = images.map((image) => {
    const c: JsonObject = { image, name: containerNameFromImage(image) };
    if (port !== undefined) c.ports = [{ containerPort: port }];
    c.resources = {};
    return c;
  });
  const labels = { app: name };
  const manifest: Manifest = {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: { labels, name },
    spec: {
      replicas: int(flags, 'replicas') ?? 1,
      selector: { matchLabels: { ...labels } },
      strategy: {},
      template: { metadata: { labels: { ...labels } }, spec: { containers } },
    },
    status: {},
  };
  return submit(ctx, kindInfo('Deployment')!, manifest, {
    dryRun: dryRunMode(str(flags, 'dry-run')),
    output: str(flags, 'output'),
    alreadyExists: (msg) =>
      `error: failed to create deployment: ${msg.replace(/^Error from server \(AlreadyExists\): /, '')}`,
  });
}

function parseTcp(spec: string): { name: string; port: number; targetPort: number } {
  const [p, t] = spec.split(':');
  const port = Number(p);
  const targetPort = t === undefined ? port : Number(t);
  if (!Number.isInteger(port) || !Number.isInteger(targetPort))
    throw new KubectlError(`error: invalid port spec: ${spec}`);
  return { name: `${port}-${targetPort}`, port, targetPort };
}

function createService(ctx: Kctx, words: string[]): number {
  const type = words[0];
  const rest = words.slice(1);
  if (type !== 'clusterip' && type !== 'nodeport') {
    throw new KubectlError(notSupported(`kubectl create service ${type ?? ''}`.trim()));
  }
  const { flags, args } = parse(
    ctx,
    rest,
    [
      { name: 'tcp', type: 'stringArray' },
      { name: 'node-port', type: 'int' },
      { name: 'clusterip', type: 'string', unsupported: true },
      DRY_RUN,
      OUTPUT,
    ],
    `create service ${type}`,
  );
  const name = args[0];
  if (!name)
    throw new KubectlError(
      `error: NAME is required for ${type}\nSee 'kubectl create service ${type} -h' for help and examples`,
    );
  const tcp = arr(flags, 'tcp');
  if (!tcp.length) throw new KubectlError('error: required flag(s) "tcp" not set');
  const nodePort = int(flags, 'node-port');
  const ports = tcp.map((s) => {
    const p = parseTcp(s);
    const out: JsonObject = { name: p.name, port: p.port, protocol: 'TCP', targetPort: p.targetPort };
    if (type === 'nodeport' && nodePort) out.nodePort = nodePort;
    return out;
  });
  const manifest: Manifest = {
    apiVersion: 'v1',
    kind: 'Service',
    metadata: { labels: { app: name }, name },
    spec: { ports, selector: { app: name }, type: type === 'nodeport' ? 'NodePort' : 'ClusterIP' },
    status: { loadBalancer: {} },
  };
  return submit(ctx, kindInfo('Service')!, manifest, {
    dryRun: dryRunMode(str(flags, 'dry-run')),
    output: str(flags, 'output'),
  });
}

export function runExpose(ctx: Kctx, words: string[]): number {
  const { flags, args } = parse(
    ctx,
    words,
    [
      { name: 'port', type: 'string' },
      { name: 'target-port', type: 'string' },
      { name: 'type', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'protocol', type: 'string' },
      { name: 'selector', type: 'string' },
      { name: 'labels', short: 'l', type: 'string' },
      DRY_RUN,
      OUTPUT,
      { name: 'external-ip', type: 'string', unsupported: true },
      { name: 'cluster-ip', type: 'string', unsupported: true },
      { name: 'load-balancer-ip', type: 'string', unsupported: true },
    ],
    'expose',
  );
  let type: string | undefined;
  let name: string | undefined;
  if (args.length === 1 && args[0]!.includes('/')) [type, name] = args[0]!.split('/', 2);
  else [type, name] = args;
  if (!type || !name) {
    throw new KubectlError(
      `error: You must provide one or more resources by argument or filename.\nExample resource specifications include:\n   '-f rsrc.yaml'\n   '--filename=rsrc.json'\n   '<resource> <name>'\n   '<resource>'`,
    );
  }
  const info = resolveKind(type);
  if (!['Pod', 'Deployment', 'ReplicaSet', 'Service'].includes(info.kind)) {
    throw new KubectlError(`error: cannot expose a ${info.kind}`);
  }
  ctx.call('get', info.kind, name);
  const target = getObject(ctx.state, info.kind, name, ctx.namespace);
  if (!target)
    throw new KubectlError(
      `Error from server (NotFound): ${info.group ? `${info.plural}.${info.group}` : info.plural} "${name}" not found`,
    );

  let selector: Record<string, string> | undefined;
  let containerPorts: number[] = [];
  if (target.kind === 'Pod') {
    selector = target.metadata.labels;
    containerPorts = target.spec.containers.flatMap((c) => (c.ports ?? []).map((p) => p.containerPort));
  } else if (target.kind === 'Deployment' || target.kind === 'ReplicaSet') {
    if (target.spec.selector.matchExpressions?.length) {
      throw new KubectlError(
        `error: couldn't retrieve selectors via --selector flag or introspection: ${info.plural}.apps "${name}" uses match expressions, which can't be turned into a Service selector`,
      );
    }
    selector = target.spec.selector.matchLabels;
    containerPorts = target.spec.template.spec.containers.flatMap((c) =>
      (c.ports ?? []).map((p) => p.containerPort),
    );
  } else if (target.kind === 'Service') {
    selector = target.spec.selector;
    containerPorts = target.spec.ports.map((p) => p.port);
  }
  const selFlag = str(flags, 'selector');
  if (selFlag)
    selector = Object.fromEntries(selFlag.split(',').map((kv) => kv.split('=') as [string, string]));
  if (!selector || !Object.keys(selector).length) {
    throw new KubectlError(
      `error: couldn't retrieve selectors via --selector flag or introspection: the ${info.singular} has no labels`,
    );
  }
  const portFlag = str(flags, 'port');
  const portList = portFlag !== undefined ? portFlag.split(',').map(Number) : containerPorts;
  if (!portList.length || portList.some((p) => !Number.isInteger(p))) {
    throw new KubectlError(
      `error: couldn't find port via --port flag or introspection\nSee 'kubectl expose -h' for help and examples`,
    );
  }
  const targetPort = str(flags, 'target-port');
  const protocol = str(flags, 'protocol') ?? 'TCP';
  const ports = portList.map((p, i) => {
    const out: JsonObject = { port: p, protocol };
    if (portList.length > 1) out.name = `port-${i + 1}`;
    if (targetPort !== undefined) out.targetPort = /^\d+$/.test(targetPort) ? Number(targetPort) : targetPort;
    else if (portFlag === undefined) out.targetPort = p;
    return out;
  });
  const svcType = str(flags, 'type');
  if (svcType !== undefined && !['ClusterIP', 'NodePort'].includes(svcType)) {
    if (['LoadBalancer', 'ExternalName'].includes(svcType))
      throw new KubectlError(notSupported(`--type=${svcType}`));
    throw new KubectlError(`error: invalid service type: ${svcType}`);
  }
  const svcName = str(flags, 'name') ?? name;
  const labelsFlag = str(flags, 'labels');
  const labels = labelsFlag ? parseLabels(labelsFlag) : target.metadata.labels;
  const manifest: Manifest = {
    apiVersion: 'v1',
    kind: 'Service',
    metadata: { ...(labels ? { labels: { ...labels } } : {}), name: svcName },
    spec: { ports, selector: { ...selector }, ...(svcType ? { type: svcType } : {}) },
    status: { loadBalancer: {} },
  };
  return submit(ctx, kindInfo('Service')!, manifest, {
    dryRun: dryRunMode(str(flags, 'dry-run')),
    output: str(flags, 'output'),
    verb: 'exposed',
  });
}
