// docker run: create + start, detached (-d) or attached to the terminal.

import {
  allocateHostPort,
  createContainer,
  findContainer,
  removeContainer,
  startContainer,
} from '../../../sim/docker/containers';
import { findLocalImage } from '../../../sim/docker/localImages';
import { parseRef } from '../../../sim/docker/refs';
import { pullImage } from '../../../sim/docker/registry';
import type { DockerContainer, DockerPortBinding } from '../../../sim/docker/types';
import type { FlagSpec } from '../../flags';
import { arr, bool, str } from '../../flags';
import { notSupported } from '../../types';
import { argCountError, DockerError, parse, runError, type Dctx } from '../context';
import { pullLines } from './pull';

/** Seconds a foreground `docker run` waits for a short-lived container before handing back the prompt. */
export const FOREGROUND_WAIT_LIMIT = 120;

const RUN_FLAGS: FlagSpec[] = [
  { name: 'detach', short: 'd', type: 'bool' },
  { name: 'publish', short: 'p', type: 'stringArray' },
  { name: 'publish-all', short: 'P', type: 'bool' },
  { name: 'name', type: 'string' },
  { name: 'env', short: 'e', type: 'stringArray' },
  { name: 'rm', type: 'bool' },
  { name: 'interactive', short: 'i', type: 'bool' },
  { name: 'tty', short: 't', type: 'bool' },
  { name: 'entrypoint', type: 'string' },
  { name: 'volume', short: 'v', type: 'stringArray', unsupported: true },
  { name: 'mount', type: 'stringArray', unsupported: true },
  { name: 'network', type: 'string', unsupported: true },
  { name: 'restart', type: 'string', unsupported: true },
  { name: 'env-file', type: 'stringArray', unsupported: true },
  { name: 'workdir', short: 'w', type: 'string', unsupported: true },
  { name: 'user', short: 'u', type: 'string', unsupported: true },
  { name: 'platform', type: 'string', unsupported: true },
  { name: 'memory', short: 'm', type: 'string', unsupported: true },
  { name: 'cpus', type: 'string', unsupported: true },
  { name: 'hostname', short: 'h', type: 'string', unsupported: true },
  { name: 'label', short: 'l', type: 'stringArray', unsupported: true },
  { name: 'init', type: 'bool', unsupported: true },
  { name: 'pull', type: 'string', unsupported: true },
  { name: 'attach', short: 'a', type: 'stringArray', unsupported: true },
];

/** Split `docker run` words into flags, the image and the command (flags stop at the image). */
export function splitRunArgs(words: string[]): { flagWords: string[]; image?: string; command: string[] } {
  const byName = new Map(RUN_FLAGS.map((s) => [s.name, s]));
  const byShort = new Map(RUN_FLAGS.filter((s) => s.short).map((s) => [s.short!, s]));
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (w === '--') return { flagWords: words.slice(0, i), image: words[i + 1], command: words.slice(i + 2) };
    if (w.startsWith('--') && w.length > 2) {
      const spec = byName.get(w.slice(2).split('=')[0]!);
      if (!spec) return { flagWords: words.slice(0, i + 1), command: [] };
      if (spec.type !== 'bool' && !w.includes('=')) i++;
      continue;
    }
    if (w.startsWith('-') && w.length > 1) {
      for (let j = 1; j < w.length; j++) {
        const spec = byShort.get(w[j]!);
        if (!spec) return { flagWords: words.slice(0, i + 1), command: [] };
        if (spec.type !== 'bool') {
          if (j === w.length - 1) i++;
          break;
        }
      }
      continue;
    }
    return { flagWords: words.slice(0, i), image: w, command: words.slice(i + 1) };
  }
  return { flagWords: words, command: [] };
}

function parsePublish(spec: string): DockerPortBinding {
  let rest = spec;
  let protocol: 'tcp' | 'udp' = 'tcp';
  const slash = rest.lastIndexOf('/');
  if (slash >= 0) {
    const proto = rest.slice(slash + 1);
    if (proto !== 'tcp' && proto !== 'udp') throw runError(`invalid proto: ${proto}`);
    protocol = proto;
    rest = rest.slice(0, slash);
  }
  const parts = rest.split(':');
  let hostIp = '0.0.0.0';
  let hostPort = '';
  let containerPort: string;
  if (parts.length === 1) containerPort = parts[0]!;
  else if (parts.length === 2) [hostPort, containerPort] = parts as [string, string];
  else [hostIp, hostPort, containerPort] = parts.slice(-3) as [string, string, string];
  const valid = (p: string) => /^\d+$/.test(p) && Number(p) > 0 && Number(p) < 65536;
  if (!valid(containerPort)) throw runError(`invalid containerPort: ${containerPort}`);
  if (hostPort !== '' && !valid(hostPort)) throw runError(`invalid hostPort: ${hostPort}`);
  return {
    hostIp: hostIp || '0.0.0.0',
    hostPort: hostPort === '' ? 0 : Number(hostPort),
    containerPort: Number(containerPort),
    protocol,
  };
}

function emitLogs(ctx: Dctx, c: DockerContainer, from: number): number {
  const lines = c.logs.slice(from);
  let cur: { stream: 'out' | 'err'; text: string[] } | undefined;
  const flush = () => {
    if (!cur) return;
    if (cur.stream === 'out') ctx.out(cur.text.join('\n'));
    else ctx.err(cur.text.join('\n'));
  };
  for (const l of lines) {
    if (cur && cur.stream === l.stream) cur.text.push(l.text);
    else {
      flush();
      cur = { stream: l.stream, text: [l.text] };
    }
  }
  flush();
  return c.logs.length;
}

export function run(ctx: Dctx, words: string[]): number {
  const split = splitRunArgs(words);
  const { flags } = parse(split.flagWords, RUN_FLAGS, 'run');
  if (!split.image) throw argCountError('run', 'at least 1 argument');
  const imageText = split.image;
  const ref = parseRef(imageText);
  if (!ref.ok) throw runError(`${ref.error}.`);
  const detached = bool(flags, 'detach');
  const interactive = bool(flags, 'interactive') || bool(flags, 'tty');

  const ports: DockerPortBinding[] = arr(flags, 'publish').map(parsePublish);

  let image = findLocalImage(ctx.docker, ref.value.ref);
  if (!image) {
    ctx.err(`Unable to find image '${ref.value.ref}' locally`);
    const pulled = pullImage(ctx.state, ref.value.ref);
    if (!pulled.ok) throw runError(`Error response from daemon: ${pulled.error}`);
    ctx.err(pullLines(pulled.value).join('\n'));
    image = pulled.value.image;
  }

  const entrypoint = str(flags, 'entrypoint');
  const command = split.command;
  if (interactive) {
    const argv = command.length
      ? command
      : entrypoint !== undefined
        ? [entrypoint]
        : (image.config.cmd ?? []);
    const shell = /^(\/bin\/)?(sh|ash|bash)$/.test(argv[0] ?? '') && argv[1] !== '-c';
    const repl = /^(node|python3?)$/.test(argv[argv.length - 1] ?? '') && argv.length <= 2;
    if (shell || repl) {
      throw new DockerError(
        notSupported('interactive containers (docker run -it with a shell or REPL)') +
          ' Run a command instead, e.g. `docker run --rm busybox:1.37 ls /`.',
      );
    }
  }

  const autoRemove = bool(flags, 'rm');
  for (const p of ports) if (p.hostPort === 0) p.hostPort = allocateHostPort(ctx.docker);
  const created = createContainer(ctx.state, {
    image,
    imageRef: imageText,
    ...(str(flags, 'name') !== undefined ? { name: str(flags, 'name')! } : {}),
    env: arr(flags, 'env'),
    ports,
    publishAll: bool(flags, 'publish-all'),
    command,
    ...(entrypoint !== undefined ? { entrypoint } : {}),
    detached,
    // Foreground runs remove the container themselves once they have its exit code.
    autoRemove: autoRemove && detached,
  });
  if (!created.ok) throw runError(`Error response from daemon: ${created.error}`);
  const c = created.value;
  if (detached) {
    ctx.out(c.id);
    const started = startContainer(ctx.state, c);
    if (!started.ok) throw runError(`Error response from daemon: ${started.error}`, started.exitCode ?? 125);
    return 0;
  }

  const started = startContainer(ctx.state, c);
  if (!started.ok) {
    if (autoRemove) removeContainer(ctx.state, c, true, c.name);
    throw runError(`Error response from daemon: ${started.error}`, started.exitCode ?? 125);
  }
  let shown = emitLogs(ctx, c, 0);
  const id = c.id;
  const current = () => findContainer(ctx.docker, id)!;
  const exitAfter = c.behaviour.exitAfterSeconds;
  if (
    c.state === 'running' &&
    exitAfter !== undefined &&
    Number.isFinite(exitAfter) &&
    exitAfter <= FOREGROUND_WAIT_LIMIT
  ) {
    while (current().state === 'running') {
      ctx.advance();
      shown = emitLogs(ctx, current(), shown);
    }
  }
  const now = current();
  if (now.state === 'running') {
    if (autoRemove) now.autoRemove = true;
    ctx.err(
      `kubegame: ${now.name} keeps running. A real terminal would stay attached to it until you press Ctrl+C; here you get your prompt back. Use \`docker logs ${now.name}\` and \`docker stop ${now.name}\`.`,
    );
    return 0;
  }
  const code = now.exitCode ?? 0;
  if (autoRemove) removeContainer(ctx.state, now, true, now.name);
  return code;
}
