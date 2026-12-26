// The image catalog: which images the simulated registry has, and what
// their containers do when they run. Lessons can add their own images.

import { hashString } from './rng';
import { imageHasShell, interpretCommand, stripRegistry } from './shell';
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
    `${stamp} [notice] 1#1: start worker processes`,
  ];
}

/** Placeholder in log templates replaced with the container start time. */
export const LOG_STAMP = '{{stamp}}';

const NGINX_VERSIONS: Record<string, string> = {
  '1.25': '1.25.5',
  '1.26': '1.26.3',
  '1.27': '1.27.5',
  '1.28': '1.28.0',
  '1.29': '1.29.1',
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
    images.push(
      makeImage(`nginx:${tag}`, 68_857_691 + Number(tag.split('.')[1]) * 1000, {
        startupLogs: nginxStartupLogs(full, LOG_STAMP),
        listensOn: [80],
        response: `<!DOCTYPE html>\n<html>\n<head>\n<title>Welcome to nginx!</title>`,
      }),
    );
  }
  images.push(
    makeImage('nginx:latest', 68_870_000, {
      startupLogs: nginxStartupLogs('1.29.1', LOG_STAMP),
      listensOn: [80],
      response: `<!DOCTYPE html>\n<html>\n<head>\n<title>Welcome to nginx!</title>`,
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

/** What a container will do: its command if we can interpret it, else the image's default. */
export function behaviourFor(state: SimState, container: Container): ContainerBehaviour {
  const image = findImage(state, container.image);
  const base = image?.behaviour ?? { startupLogs: [] };
  const argv = [...(container.command ?? []), ...(container.args ?? [])];
  if (argv.length > 0 && imageHasShell(container.image)) {
    return interpretCommand(argv, container.env) ?? base;
  }
  if (container.args && !container.command && imageHasShell(container.image)) {
    return interpretCommand(container.args, container.env) ?? base;
  }
  return base;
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
