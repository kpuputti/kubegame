// The fake registry's base images (Docker Hub official images). History
// lines, sizes and digests for node:24-alpine and busybox:1.37 come from
// fixtures/real/docker; the others are realistic approximations.

import { LOG_STAMP, nginxStartupLogs } from '../images';
import { digestOf } from './hash';
import type { DockerBehaviour, DockerFs, DockerImageConfig, DockerLayer, RegistryImage } from './types';

const DAY = 86_400;

interface HistorySpec {
  by: string;
  /** Uncompressed size; omitted for metadata-only entries. */
  size?: number;
  comp?: number;
}

interface BaseSpec {
  ref: string;
  digest?: string;
  daysAgo: number;
  history: HistorySpec[];
  config: DockerImageConfig;
  behaviour: DockerBehaviour;
  fs?: DockerFs;
  binaries: string[];
}

/** Busybox applets the simulator knows about (present in alpine/busybox based images). */
export const BUSYBOX_APPLETS = [
  'sh',
  'ash',
  'echo',
  'sleep',
  'ls',
  'cat',
  'pwd',
  'env',
  'printenv',
  'whoami',
  'hostname',
  'uname',
  'true',
  'false',
  'mkdir',
  'touch',
  'rm',
  'wget',
  'ps',
  'tail',
  'date',
  'id',
];

const DEBIAN_TOOLS = [...BUSYBOX_APPLETS.filter((b) => b !== 'ash'), 'bash', 'apt-get'];

const EXITS_AT_ONCE: DockerBehaviour = { startupLogs: [], exitAfterSeconds: 0, exitCode: 0 };

const PATH_ENV = 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';

const NODE_VERSION = '24.24.0';
const NODE_ENTRYPOINT: DockerFs = {
  '/usr/local/bin/docker-entrypoint.sh': {
    content:
      '#!/bin/sh\nset -e\n\n# Run command with node if the first argument contains a "-" or is not a system command.\nif [ "${1#-}" != "${1}" ] || [ -z "$(command -v "${1}")" ] || { [ -f "${1}" ] && ! [ -x "${1}" ]; }; then\n  set -- node "$@"\nfi\n\nexec "$@"\n',
  },
};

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

function nodeAlpine(): BaseSpec {
  return {
    ref: 'node:24-alpine',
    digest: 'deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f',
    daysAgo: 10,
    history: [
      { by: 'ADD alpine-minirootfs-3.25.1-aarch64.tar.gz / # buildkit', size: 9_310_000, comp: 4_130_000 },
      { by: 'CMD ["/bin/sh"]' },
      { by: `ENV NODE_VERSION=${NODE_VERSION}` },
      {
        by: 'RUN /bin/sh -c addgroup -g 1000 node     && adduser -u 1000 -G node -s /bin/sh -D node     && apk add --no-cache         libstdc++     && apk add --no-cache --virtual .build-deps         curl     && ARCH= OPENSSL_ARCH= && alpineArch="$(apk --print-arch)" # buildkit',
        size: 161_000_000,
        comp: 57_190_000,
      },
      { by: 'ENV YARN_VERSION=1.22.22' },
      {
        by: 'RUN /bin/sh -c apk add --no-cache --virtual .build-deps-yarn curl gnupg tar   && export GNUPGHOME="$(mktemp -d)" # buildkit',
        size: 5_490_000,
        comp: 1_480_000,
      },
      { by: 'COPY docker-entrypoint.sh /usr/local/bin/ # buildkit', size: 20_480, comp: 450 },
      { by: 'ENTRYPOINT ["docker-entrypoint.sh"]' },
      { by: 'CMD ["node"]' },
    ],
    config: {
      env: [PATH_ENV, `NODE_VERSION=${NODE_VERSION}`, 'YARN_VERSION=1.22.22'],
      workdir: '/',
      entrypoint: ['docker-entrypoint.sh'],
      cmd: ['node'],
      exposedPorts: [],
    },
    behaviour: EXITS_AT_ONCE,
    fs: NODE_ENTRYPOINT,
    binaries: [...BUSYBOX_APPLETS, 'node', 'npm', 'npx', 'yarn', 'docker-entrypoint.sh'],
  };
}

function nodeDebian(): BaseSpec {
  return {
    ref: 'node:24',
    daysAgo: 10,
    history: [
      { by: "# debian.sh --arch 'arm64' out/ 'bookworm' '@1764547200'", size: 139_000_000, comp: 48_300_000 },
      {
        by: 'RUN /bin/sh -c set -eux;  apt-get update;  apt-get install -y --no-install-recommends   ca-certificates   curl # buildkit',
        size: 60_500_000,
        comp: 23_600_000,
      },
      {
        by: 'RUN /bin/sh -c set -eux;  apt-get update;  apt-get install -y --no-install-recommends   git   mercurial # buildkit',
        size: 190_000_000,
        comp: 64_000_000,
      },
      {
        by: 'RUN /bin/sh -c set -ex;  apt-get update;  apt-get install -y --no-install-recommends   autoconf   automake # buildkit',
        size: 587_000_000,
        comp: 202_000_000,
      },
      {
        by: 'RUN /bin/sh -c groupadd --gid 1000 node   && useradd --uid 1000 --gid node --shell /bin/bash --create-home node # buildkit',
        size: 8_190,
        comp: 3_300,
      },
      { by: `ENV NODE_VERSION=${NODE_VERSION}` },
      {
        by: 'RUN /bin/sh -c ARCH= && dpkgArch="$(dpkg --print-architecture)"   && case "${dpkgArch##*-}" in # buildkit',
        size: 196_000_000,
        comp: 58_100_000,
      },
      { by: 'ENV YARN_VERSION=1.22.22' },
      {
        by: 'RUN /bin/sh -c set -ex   && export GNUPGHOME="$(mktemp -d)" # buildkit',
        size: 5_330_000,
        comp: 1_250_000,
      },
      { by: 'COPY docker-entrypoint.sh /usr/local/bin/ # buildkit', size: 20_480, comp: 450 },
      { by: 'ENTRYPOINT ["docker-entrypoint.sh"]' },
      { by: 'CMD ["node"]' },
    ],
    config: {
      env: [PATH_ENV, `NODE_VERSION=${NODE_VERSION}`, 'YARN_VERSION=1.22.22'],
      workdir: '/',
      entrypoint: ['docker-entrypoint.sh'],
      cmd: ['node'],
      exposedPorts: [],
    },
    behaviour: EXITS_AT_ONCE,
    fs: NODE_ENTRYPOINT,
    binaries: [...DEBIAN_TOOLS, 'node', 'npm', 'npx', 'yarn', 'docker-entrypoint.sh', 'curl', 'git'],
  };
}

function python(): BaseSpec {
  const version = '3.13.9';
  return {
    ref: 'python:3.13-slim',
    daysAgo: 12,
    history: [
      { by: "# debian.sh --arch 'arm64' out/ 'trixie' '@1764547200'", size: 101_000_000, comp: 30_100_000 },
      { by: PATH_ENV.replace('PATH=', 'ENV PATH=') },
      { by: 'ENV LANG=C.UTF-8' },
      {
        by: 'RUN /bin/sh -c set -eux;  apt-get update;  apt-get install -y --no-install-recommends   ca-certificates   netbase   tzdata  ; # buildkit',
        size: 3_810_000,
        comp: 1_290_000,
      },
      { by: 'ENV GPG_KEY=7169605F62C751356D054A26A821E680E5FA6305' },
      { by: `ENV PYTHON_VERSION=${version}` },
      {
        by: 'RUN /bin/sh -c set -eux;   savedAptMark="$(apt-mark showmanual)";  apt-get update; # buildkit',
        size: 41_400_000,
        comp: 11_800_000,
      },
      {
        by: 'RUN /bin/sh -c set -eux;  for src in idle3 pip3 pydoc3 python3 python3-config; do # buildkit',
        size: 16_400,
        comp: 250,
      },
      { by: 'CMD ["python3"]' },
    ],
    config: {
      env: [
        'PATH=/usr/local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
        'LANG=C.UTF-8',
        `PYTHON_VERSION=${version}`,
      ],
      workdir: '/',
      cmd: ['python3'],
      exposedPorts: [],
    },
    behaviour: EXITS_AT_ONCE,
    binaries: [...DEBIAN_TOOLS, 'python', 'python3', 'python3.13', 'pip', 'pip3'],
  };
}

function nginx(tag: string, version: string): BaseSpec {
  return {
    ref: `nginx:${tag}`,
    daysAgo: 20,
    history: [
      { by: "# debian.sh --arch 'arm64' out/ 'bookworm' '@1764547200'", size: 97_200_000, comp: 28_100_000 },
      { by: 'LABEL maintainer=NGINX Docker Maintainers <docker-maint@nginx.com>' },
      { by: `ENV NGINX_VERSION=${version}` },
      { by: 'ENV PKG_RELEASE=1~bookworm' },
      {
        by: 'RUN /bin/sh -c set -x     && groupadd --system --gid 101 nginx     && useradd --system --gid nginx --no-create-home # buildkit',
        size: 94_600_000,
        comp: 32_000_000,
      },
      { by: 'COPY docker-entrypoint.sh / # buildkit', size: 8_190, comp: 1_600 },
      {
        by: 'COPY 10-listen-on-ipv6-by-default.sh /docker-entrypoint.d # buildkit',
        size: 8_190,
        comp: 1_200,
      },
      { by: 'COPY 15-local-resolvers.envsh /docker-entrypoint.d # buildkit', size: 8_190, comp: 400 },
      { by: 'COPY 20-envsubst-on-templates.sh /docker-entrypoint.d # buildkit', size: 8_190, comp: 1_200 },
      { by: 'COPY 30-tune-worker-processes.sh /docker-entrypoint.d # buildkit', size: 8_190, comp: 1_600 },
      { by: 'ENTRYPOINT ["/docker-entrypoint.sh"]' },
      { by: 'EXPOSE map[80/tcp:{}]' },
      { by: 'STOPSIGNAL SIGQUIT' },
      { by: 'CMD ["nginx" "-g" "daemon off;"]' },
    ],
    config: {
      env: [PATH_ENV, `NGINX_VERSION=${version}`, 'PKG_RELEASE=1~bookworm'],
      workdir: '/',
      entrypoint: ['/docker-entrypoint.sh'],
      cmd: ['nginx', '-g', 'daemon off;'],
      exposedPorts: ['80/tcp'],
      stopSignal: 'SIGQUIT',
    },
    behaviour: {
      startupLogs: nginxStartupLogs(version, LOG_STAMP),
      listensOn: [80],
      staticRoot: '/usr/share/nginx/html',
      serverName: `nginx/${version}`,
      requestLog:
        '172.17.0.1 - - [${clfTime}] "${method} ${path} HTTP/1.1" ${status} ${bytes} "-" "curl/8.7.1" "-"',
      stopExitCode: 0,
    },
    fs: {
      '/usr/share/nginx/html/index.html': { content: NGINX_WELCOME },
      '/usr/share/nginx/html/50x.html': {
        content: '<!DOCTYPE html>\n<html>\n<head>\n<title>Error</title>\n',
      },
      '/docker-entrypoint.sh': { content: '#!/bin/sh\n' },
    },
    binaries: [...DEBIAN_TOOLS, 'nginx', '/docker-entrypoint.sh', 'curl'],
  };
}

function busybox(): BaseSpec {
  return {
    ref: 'busybox:1.37',
    digest: '5b0da975d434fb4475a57a353c505122dffbe8b066b7414a3a4391e20bc41028',
    daysAgo: 30,
    history: [
      { by: 'ADD busybox.tar.xz / # buildkit', size: 4_240_000, comp: 1_900_000 },
      { by: 'CMD ["sh"]' },
    ],
    config: { env: [PATH_ENV], workdir: '/', cmd: ['sh'], exposedPorts: [] },
    behaviour: EXITS_AT_ONCE,
    binaries: [...BUSYBOX_APPLETS, 'busybox'],
  };
}

function alpine(): BaseSpec {
  return {
    ref: 'alpine:3.22',
    digest: digestOf('manifest|alpine:3.22'),
    daysAgo: 25,
    history: [
      { by: 'ADD alpine-minirootfs-3.22.2-aarch64.tar.gz / # buildkit', size: 8_510_000, comp: 4_000_000 },
      { by: 'CMD ["/bin/sh"]' },
    ],
    config: { env: [PATH_ENV], workdir: '/', cmd: ['/bin/sh'], exposedPorts: [] },
    behaviour: EXITS_AT_ONCE,
    binaries: [...BUSYBOX_APPLETS, 'apk'],
  };
}

const REGISTRY_LOG_SUFFIX =
  'go.version=go1.20.8 instance.id=5c3a6c2e-7e1f-4d47-9a3e-2b8f0d4c9e11 service=registry version=2.8.3';

function registry(): BaseSpec {
  const line = (level: string, msg: string) =>
    `time="{{rfc3339}}" level=${level} msg="${msg}" ${REGISTRY_LOG_SUFFIX}`;
  return {
    ref: 'registry:2',
    digest: digestOf('a3d8aaa63ed8-registry:2').replace(/^.{12}/, 'a3d8aaa63ed8'),
    daysAgo: 400,
    history: [
      { by: 'ADD alpine-minirootfs-3.18.4-aarch64.tar.gz / # buildkit', size: 8_010_000, comp: 3_330_000 },
      { by: 'CMD ["/bin/sh"]' },
      {
        by: 'RUN /bin/sh -c set -eux; \tapk add --no-cache ca-certificates; # buildkit',
        size: 668_000,
        comp: 300_000,
      },
      { by: 'COPY ./registry/registry /bin/registry # buildkit', size: 17_900_000, comp: 6_040_000 },
      {
        by: 'COPY ./registry/config-example.yml /etc/docker/registry/config.yml # buildkit',
        size: 8_190,
        comp: 400,
      },
      { by: 'VOLUME [/var/lib/registry]' },
      { by: 'EXPOSE map[5000/tcp:{}]' },
      { by: 'COPY docker-entrypoint.sh /entrypoint.sh # buildkit', size: 8_190, comp: 400 },
      { by: 'ENTRYPOINT ["/entrypoint.sh"]' },
      { by: 'CMD ["/etc/docker/registry/config.yml"]' },
    ],
    config: {
      env: [PATH_ENV],
      workdir: '/',
      entrypoint: ['/entrypoint.sh'],
      cmd: ['/etc/docker/registry/config.yml'],
      exposedPorts: ['5000/tcp'],
    },
    behaviour: {
      startupLogs: [
        line(
          'warning',
          'No HTTP secret provided - generated random secret. This may cause problems with uploads if multiple registries are behind a load-balancer. To provide a shared secret, fill in http.secret in the configuration file or set the REGISTRY_HTTP_SECRET environment variable.',
        ),
        line('info', 'redis not configured'),
        line('info', 'Starting upload purge in 55m0s'),
        line('info', 'using inmemory blob descriptor cache'),
        line('info', 'listening on [::]:5000'),
      ],
      listensOn: [5000],
      registryApi: true,
      // Go's runtime exits with status 2 on an unhandled SIGTERM.
      stopExitCode: 2,
    },
    binaries: [...BUSYBOX_APPLETS, 'registry', '/entrypoint.sh'],
  };
}

function toRegistryImage(spec: BaseSpec, now: number): RegistryImage {
  const created = now - spec.daysAgo * DAY;
  const layers: DockerLayer[] = spec.history.map((h) => ({
    id: digestOf(`layer|${h.by}|${h.size ?? 0}`),
    createdBy: h.by,
    sizeBytes: h.size ?? 0,
    compressedBytes: h.comp ?? 0,
    created,
    empty: h.size === undefined,
    ...(h.by.startsWith('# debian.sh') ? { comment: 'debuerreotype 0.16' } : {}),
  }));
  const digest = spec.digest ?? digestOf(`manifest|${spec.ref}`);
  return {
    ref: spec.ref,
    digest,
    layers,
    config: spec.config,
    behaviour: spec.behaviour,
    fs: spec.fs ?? {},
    binaries: spec.binaries,
    configDigest: digestOf(`config|${digest}`),
  };
}

/** Base images available from "Docker Hub", timestamps relative to `now` (sim seconds). */
export function baseRegistryImages(now: number): RegistryImage[] {
  const specs = [
    nodeAlpine(),
    nodeDebian(),
    python(),
    nginx('1.27', '1.27.5'),
    nginx('1.28', '1.28.0'),
    nginx('latest', '1.29.1'),
    busybox(),
    { ...busybox(), ref: 'busybox:latest' },
    alpine(),
    { ...alpine(), ref: 'alpine:latest' },
    registry(),
  ];
  return specs.map((s) => toRegistryImage(s, now));
}
