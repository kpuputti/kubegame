// The image catalog: which images the simulated registry has, and what
// their containers do when they run. Lessons can add their own images.

import { hashString } from './rng';
import { imageHasShell, interpretCommand, stripRegistry } from './shell';
import type { NetResolver } from './shell';
import type { Container, ContainerBehaviour, ImageInfo, SimState } from './types';

/** Real nginx entrypoint output (from fixtures/real/k8s/logs.txt), minus the timestamped worker lines. */
export function nginxStartupLogs(version: string, stamp: string): string[] {
  return [
    '/docker-entrypoint.sh: /docker-entrypoint.d/ is not empty, will attempt to perform configuration',
    '/docker-entrypoint.sh: Looking for shell scripts in /docker-entrypoint.d/',
    '/docker-entrypoint.sh: Launching /docker-entrypoint.d/10-listen-on-ipv6-by-default.sh',
    '10-listen-on-ipv6-by-default.sh: info: Getting the checksum of /etc/nginx/conf.d/default.conf',
    '10-listen-on-ipv6-by-default.sh: info: Enabled listen on IPv6 in /etc/nginx/conf.d/default.conf',
    '/docker-entrypoint.sh: Sourcing /docker-entrypoint.d/15-local-resolvers.envsh',
    '/docker-entrypoint.sh: Launching /docker-entrypoint.d/20-envsubst-on-templates.sh',
    '/docker-entrypoint.sh: Launching /docker-entrypoint.d/30-tune-worker-processes.sh',
    '/docker-entrypoint.sh: Configuration complete; ready for start up',
    `${stamp} [notice] 1#1: using the "epoll" event method`,
    `${stamp} [notice] 1#1: nginx/${version}`,
    `${stamp} [notice] 1#1: built by gcc 12.2.0 (Debian 12.2.0-14)`,
    `${stamp} [notice] 1#1: OS: Linux 6.8.0-117-generic`,
    `${stamp} [notice] 1#1: getrlimit(RLIMIT_NOFILE): 1073741816:1073741816`,
    `${stamp} [notice] 1#1: start worker processes`,
    `${stamp} [notice] 1#1: start worker process ${LOG_WORKER_PID}`,
  ];
}

/** The default nginx index.html (what `curl`/`wget` get from a stock nginx). */
export const NGINX_WELCOME = `<!DOCTYPE html>
<html>
<head>
<title>Welcome to nginx!</title>
<style>
html { color-scheme: light dark; }
body { width: 35em; margin: 0 auto;
font-family: Tahoma, Verdana, Arial, sans-serif; }
</style>
</head>
<body>
<h1>Welcome to nginx!</h1>
<p>If you see this page, the nginx web server is successfully installed and
working. Further configuration is required.</p>

<p>For online documentation and support please refer to
<a href="http://nginx.org/">nginx.org</a>.<br/>
Commercial support is available at
<a href="http://nginx.com/">nginx.com</a>.</p>

<p><em>Thank you for using nginx.</em></p>
</body>
</html>
`;

/** Placeholder in log templates replaced with the container start time. */
export const LOG_STAMP = '{{stamp}}';
/** A log line containing this repeats once per CPU of the node, with increasing process ids. */
export const LOG_WORKER_PID = '{{worker-pid}}';

const NGINX_PATHS = ['/', '/index.html'];

const NGINX_VERSIONS: Record<string, string> = {
  '1.25': '1.25.5',
  '1.26': '1.26.3',
  '1.27': '1.27.5',
  '1.28': '1.28.0',
  '1.29': '1.29.1',
};

/** Image sizes the kubelet reported on the capture cluster (fixtures/real/k8s/pod-image-change.txt). */
const NGINX_SIZES: Record<string, number> = { '1.27': 68_857_691, '1.28': 61_257_743 };
/** Their repo digests, as `describe pod` shows in Image ID. */
const NGINX_DIGESTS: Record<string, string> = {
  '1.27': 'sha256:6784fb0834aa7dbbe12e3d7471e69c290df3e6ba810dc38b34ae33d3c1c05f7d',
  '1.28': 'sha256:146adea4768b83c607d0bdfa4188464e3da6e0a3ad4475db1d1d8f64f27c29cc',
};

function digestFor(ref: string): string {
  const h = (n: number) => hashString(`${ref}#${n}`).toString(16).padStart(8, '0');
  return `sha256:${h(1)}${h(2)}${h(3)}${h(4)}${h(5)}${h(6)}${h(7)}${h(8)}`;
}

export function makeImage(ref: string, sizeBytes: number, behaviour: ContainerBehaviour): ImageInfo {
  return { ref, sizeBytes, digest: digestFor(ref), behaviour };
}

export function defaultImages(): ImageInfo[] {
  const images: ImageInfo[] = [];
  for (const [tag, full] of Object.entries(NGINX_VERSIONS)) {
    images.push({
      ...makeImage(`nginx:${tag}`, NGINX_SIZES[tag] ?? 68_857_691 + Number(tag.split('.')[1]) * 1000, {
        startupLogs: nginxStartupLogs(full, LOG_STAMP),
        listensOn: [80],
        response: NGINX_WELCOME,
        servesPaths: NGINX_PATHS,
      }),
      ...(NGINX_DIGESTS[tag] ? { digest: NGINX_DIGESTS[tag] } : {}),
    });
  }
  images.push(
    makeImage('nginx:latest', 68_870_000, {
      startupLogs: nginxStartupLogs('1.29.1', LOG_STAMP),
      listensOn: [80],
      response: NGINX_WELCOME,
      servesPaths: NGINX_PATHS,
    }),
  );
  for (const tag of ['1.36', '1.37', 'latest']) {
    // busybox's default command is `sh`, which exits at once without a TTY.
    images.push(
      makeImage(`busybox:${tag}`, 2_156_000, { startupLogs: [], exitAfterSeconds: 0, exitCode: 0 }),
    );
  }
  for (const tag of ['3.21', '3.22', 'latest']) {
    images.push(makeImage(`alpine:${tag}`, 3_650_000, { startupLogs: [], exitAfterSeconds: 0, exitCode: 0 }));
  }
  return images;
}

/** Normalise an image reference: drop docker.io/library, add `:latest` when no tag. */
export function normaliseImageRef(image: string): string {
  const ref = stripRegistry(image.trim());
  const lastSlash = ref.lastIndexOf('/');
  const tagPart = ref.slice(lastSlash + 1);
  if (tagPart.includes(':') || tagPart.includes('@')) return ref;
  return `${ref}:latest`;
}

export function findImage(state: SimState, image: string): ImageInfo | undefined {
  return state.images[normaliseImageRef(image)];
}

/**
 * Kubernetes expands `$(VAR)` in command and args from the container's env
 * before starting it; `$$` escapes a `$`, and unknown variables stay as typed.
 */
export function expandEnvRefs(arg: string, env: Container['env']): string {
  const vars = new Map((env ?? []).map((e) => [e.name, e.value ?? '']));
  return arg.replace(/\$\$|\$\(([A-Za-z_][A-Za-z0-9_]*)\)/g, (m, name: string | undefined) => {
    if (m === '$$') return '$';
    return vars.has(name!) ? vars.get(name!)! : m;
  });
}

const NGINX_IMAGE = /^nginx(:|$)/;
const NGINX_SERVER = /^(\/usr\/sbin\/)?nginx$|^\/docker-entrypoint\.sh$/;

/** Images whose busybox userland has `nslookup` and `wget`. */
const BUSYBOX_TOOLS = /^(busybox|alpine)(:|$)/;

/**
 * What a container will do: its command if we can interpret it, else the
 * image's default. `net` answers nslookup/wget; pass it only when the
 * container is starting, since the answer depends on the cluster right then.
 */
export function behaviourFor(state: SimState, container: Container, net?: NetResolver): ContainerBehaviour {
  const image = findImage(state, container.image);
  const base = withEnv(image?.behaviour ?? { startupLogs: [] }, container.env);
  const argv = [...(container.command ?? []), ...(container.args ?? [])].map((a) =>
    expandEnvRefs(a, container.env),
  );
  if (argv.length > 0 && imageHasShell(container.image)) {
    // nginx's entrypoint script execs its arguments; `nginx ...` itself is the default server.
    if (NGINX_SERVER.test(argv[0]!) && NGINX_IMAGE.test(stripRegistry(container.image))) return base;
    const tools = BUSYBOX_TOOLS.test(stripRegistry(container.image)) ? net : undefined;
    return interpretCommand(argv, container.env, tools) ?? base;
  }
  return base;
}

/** The value of an environment variable set on a container (undefined when unset). */
export function envValue(env: Container['env'], name: string): string | undefined {
  return env?.find((e) => e.name === name)?.value;
}

/**
 * An app's behaviour given its environment: a missing required variable
 * makes it log an error and exit 1 at start; `${NAME}` in its startup logs
 * is the variable's value.
 */
function withEnv(behaviour: ContainerBehaviour, env: Container['env']): ContainerBehaviour {
  if (!behaviour.requiresEnv && !behaviour.startupLogs.some((l) => l.includes('${'))) return behaviour;
  const missing = behaviour.requiresEnv?.find((r) => !envValue(env, r.name));
  if (missing) {
    return { startupLogs: missing.logs, exitAfterSeconds: 0, exitCode: 1 };
  }
  return {
    ...behaviour,
    startupLogs: behaviour.startupLogs.map((l) =>
      l.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name: string) => envValue(env, name) ?? ''),
    ),
  };
}

/** Docker Hub style "docker.io/library/nginx:1.27" for status.image. */
export function fullyQualified(image: string): string {
  const ref = normaliseImageRef(image);
  const first = ref.split('/')[0]!;
  if (ref.includes('/') && (first.includes('.') || first.includes(':') || first === 'localhost')) return ref;
  return ref.includes('/') ? `docker.io/${ref}` : `docker.io/library/${ref}`;
}

export function imageIdFor(state: SimState, image: string): string {
  const info = findImage(state, image);
  const repo = fullyQualified(image).replace(/:[^:/]+$/, '');
  return `${repo}@${info?.digest ?? digestFor(image)}`;
}
