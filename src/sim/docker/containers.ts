// Container lifecycle: create, start, stop, kill, remove. Mutates the given
// state (callers clone first). Error strings are the daemon's wording
// without the CLI's "Error response from daemon: " prefix.

import { logSim } from '../events';
import { LOG_WORKER_PID } from '../images';
import { pick } from '../rng';
import { SIM_EPOCH_MS } from '../time';
import type { SimState } from '../types';
import { digestOf, randomHex64 } from './hash';
import { pruneDangling } from './localImages';
import { ADJECTIVES, SURNAMES } from './namesList';
import { resolveProcess } from './programs';
import { clearLocalRegistry } from './registry';
import { mergeEnv } from './template';
import type { DockerContainer, DockerImage, DockerPortBinding, DockerState } from './types';

export interface CreateOptions {
  image: DockerImage;
  /** The reference as typed (shown in `docker ps`). */
  imageRef: string;
  name?: string;
  /** `-e` values: "KEY=value" (a bare "KEY" takes the host's value; the sim has none, so it is unset). */
  env?: string[];
  ports?: DockerPortBinding[];
  /** -P: publish every exposed port on an ephemeral host port. */
  publishAll?: boolean;
  /** Replaces the image's CMD. */
  command?: string[];
  /** --entrypoint: replaces the image's ENTRYPOINT (and resets CMD unless a command is given). */
  entrypoint?: string;
  detached: boolean;
  autoRemove: boolean;
}

export type Res<T> = { ok: true; value: T } | { ok: false; error: string; exitCode?: number };

const NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/;

export function findContainer(docker: DockerState, nameOrId: string): DockerContainer | undefined {
  const key = nameOrId.replace(/^\//, '');
  const byName = docker.containers.find((c) => c.name === key);
  if (byName) return byName;
  const byId = docker.containers.find((c) => c.id === key);
  if (byId) return byId;
  if (/^[0-9a-f]+$/.test(key)) {
    const matches = docker.containers.filter((c) => c.id.startsWith(key));
    if (matches.length === 1) return matches[0];
  }
  return undefined;
}

/** Docker's random "adjective_surname" names, from the seeded RNG. */
export function generateName(state: SimState): string {
  const docker = state.docker!;
  for (let i = 0; i < 100; i++) {
    const name = `${pick(state.rng, ADJECTIVES)}_${pick(state.rng, SURNAMES)}`;
    if (name === 'boring_wozniak') continue; // Steve Wozniak is not boring (real Docker rule).
    if (!docker.containers.some((c) => c.name === name)) return name;
  }
  return `container_${docker.seq}`;
}

export function allocateHostPort(docker: DockerState): number {
  let port = docker.nextEphemeralPort;
  while (docker.containers.some((c) => c.ports.some((p) => p.hostPort === port))) port++;
  docker.nextEphemeralPort = port + 1;
  return port;
}

export function createContainer(state: SimState, opts: CreateOptions): Res<DockerContainer> {
  const docker = state.docker!;
  if (opts.name !== undefined) {
    if (!NAME_RE.test(opts.name)) {
      return {
        ok: false,
        error: `Invalid container name (${opts.name}), only [a-zA-Z0-9][a-zA-Z0-9_.-] are allowed`,
      };
    }
    const other = docker.containers.find((c) => c.name === opts.name);
    if (other) {
      return {
        ok: false,
        error: `Conflict. The container name "/${opts.name}" is already in use by container "${other.id}". You have to remove (or rename) that container to be able to reuse that name.`,
      };
    }
  }
  const { image } = opts;
  const entrypoint =
    opts.entrypoint !== undefined
      ? opts.entrypoint
        ? [opts.entrypoint]
        : []
      : (image.config.entrypoint ?? []);
  const cmd =
    opts.command && opts.command.length > 0
      ? opts.command
      : opts.entrypoint !== undefined
        ? []
        : (image.config.cmd ?? []);
  const argv = [...entrypoint, ...cmd];
  if (argv.length === 0) return { ok: false, error: 'no command specified' };
  const ports = [...(opts.ports ?? [])];
  if (opts.publishAll) {
    for (const exposed of image.config.exposedPorts) {
      const [port, proto] = exposed.split('/');
      if (ports.some((p) => p.containerPort === Number(port))) continue;
      ports.push({
        hostIp: '0.0.0.0',
        hostPort: allocateHostPort(docker),
        containerPort: Number(port),
        protocol: proto === 'udp' ? 'udp' : 'tcp',
      });
    }
  }
  docker.seq += 1;
  const container: DockerContainer = {
    id: randomHex64(state.rng),
    name: opts.name ?? generateName(state),
    image: opts.imageRef,
    imageId: image.id,
    argv,
    created: state.time,
    state: 'created',
    ports,
    exposedPorts: [...image.config.exposedPorts],
    env: mergeEnv(
      image.config.env,
      (opts.env ?? []).filter((e) => e.includes('=')),
    ),
    logs: [],
    behaviour: { startupLogs: [] },
    detached: opts.detached,
    autoRemove: opts.autoRemove,
  };
  docker.containers.push(container);
  return { ok: true, value: container };
}

function stamp(text: string, time: number): string {
  if (!text.includes('{{')) return text;
  const iso = new Date(SIM_EPOCH_MS + time * 1000).toISOString();
  const nginx = iso
    .replace(/-/g, '/')
    .replace('T', ' ')
    .replace(/\.\d+Z$/, '');
  return text.replace(/\{\{stamp\}\}/g, nginx).replace(/\{\{rfc3339\}\}/g, iso.replace(/\.\d+Z$/, 'Z'));
}

/** CPUs of the simulated Docker host (nginx starts one worker process per CPU). */
const DOCKER_HOST_CPUS = 4;

function appendLogs(c: DockerContainer, lines: string[] | undefined, time: number): void {
  const stream = c.behaviour.logStream ?? 'out';
  for (const line of lines ?? []) {
    const text = stamp(line, time);
    const expanded = text.includes(LOG_WORKER_PID)
      ? Array.from({ length: DOCKER_HOST_CPUS }, (_, i) => text.replace(LOG_WORKER_PID, String(29 + i)))
      : [text];
    for (const t of expanded) c.logs.push({ stream, text: t, time });
  }
}

/** The host port a running container already holds, if any (port conflicts). */
export function portHolder(
  docker: DockerState,
  binding: DockerPortBinding,
  except?: DockerContainer,
): DockerContainer | undefined {
  return docker.containers.find(
    (c) =>
      c !== except &&
      c.state === 'running' &&
      c.ports.some(
        (p) =>
          p.hostPort === binding.hostPort &&
          p.protocol === binding.protocol &&
          (p.hostIp === binding.hostIp || p.hostIp === '0.0.0.0' || binding.hostIp === '0.0.0.0'),
      ),
  );
}

export function startContainer(state: SimState, c: DockerContainer): Res<DockerContainer> {
  const docker = state.docker!;
  if (c.state === 'running') return { ok: true, value: c };
  for (const binding of c.ports) {
    if (portHolder(docker, binding, c)) {
      return {
        ok: false,
        exitCode: 125,
        error: `failed to set up container networking: driver failed programming external connectivity on endpoint ${c.name} (${digestOf(`endpoint|${c.id}`)}): Bind for ${binding.hostIp}:${binding.hostPort} failed: port is already allocated`,
      };
    }
  }
  const image = docker.images.find((i) => i.id === c.imageId);
  if (!image) return { ok: false, error: `No such image: ${c.image}`, exitCode: 125 };
  const proc = resolveProcess(c.argv, {
    image,
    env: c.env,
    programs: docker.programs,
    containerId: c.id,
    time: state.time,
  });
  if (!proc.ok) {
    c.exitCode = proc.exitCode;
    return { ok: false, error: proc.error, exitCode: proc.exitCode };
  }
  c.behaviour = proc.behaviour;
  c.state = 'running';
  c.startedAt = state.time;
  delete c.finishedAt;
  delete c.exitCode;
  appendLogs(c, proc.behaviour.startupLogs, state.time);
  logSim(state, {
    component: 'docker',
    reason: 'Started',
    message: `container ${c.name} started (${c.argv.join(' ')})`,
  });
  if (proc.behaviour.exitAfterSeconds === 0)
    exitContainer(state, c, proc.behaviour.exitCode ?? 0, proc.behaviour.exitLogs);
  return { ok: true, value: c };
}

/** The process ended with `code`. Removes the container when it was started with --rm. */
export function exitContainer(state: SimState, c: DockerContainer, code: number, lines?: string[]): void {
  appendLogs(c, lines, state.time);
  c.state = 'exited';
  c.exitCode = code;
  c.finishedAt = state.time;
  delete c.killAt;
  logSim(state, {
    component: 'docker',
    reason: code === 0 ? 'Exited' : 'Died',
    message: `container ${c.name} exited with code ${code}${code === 137 ? ' (killed by SIGKILL)' : ''}`,
    type: code === 0 ? 'Normal' : 'Warning',
  });
  if (c.autoRemove) removeContainerRecord(state, c);
}

/**
 * `docker stop`: send the stop signal. Processes that handle it exit now;
 * PID 1 without a handler ignores it and is SIGKILLed (exit 137) after
 * `timeout` seconds (tickDocker does that).
 */
export function stopContainer(
  state: SimState,
  c: DockerContainer,
  timeout = 10,
): 'stopped' | 'pending' | 'not-running' {
  if (c.state !== 'running') return 'not-running';
  if (c.behaviour.ignoresSigterm && timeout > 0) {
    c.killAt = state.time + timeout;
    logSim(state, {
      component: 'docker',
      reason: 'Stopping',
      message: `sent SIGTERM to ${c.name}; PID 1 has no handler for it, so Docker will SIGKILL it in ${timeout}s`,
    });
    return 'pending';
  }
  if (c.behaviour.ignoresSigterm) {
    killContainer(state, c);
    return 'stopped';
  }
  exitContainer(state, c, c.behaviour.stopExitCode ?? 0);
  return 'stopped';
}

export function killContainer(state: SimState, c: DockerContainer): void {
  if (c.state !== 'running') return;
  exitContainer(state, c, 137);
}

function removeContainerRecord(state: SimState, c: DockerContainer): void {
  const docker = state.docker!;
  docker.containers = docker.containers.filter((x) => x.id !== c.id);
  if (c.behaviour.registryApi) for (const p of c.ports) clearLocalRegistry(docker, p.hostPort);
  pruneDangling(docker);
}

/** `docker rm [-f]`. `typed` is the name/id as the user typed it (used in the error). */
export function removeContainer(
  state: SimState,
  c: DockerContainer,
  force: boolean,
  typed: string,
): Res<void> {
  if (c.state === 'running') {
    if (!force) {
      return {
        ok: false,
        error: `cannot remove container "${typed}": container is running: stop the container before removing or force remove`,
      };
    }
    c.autoRemove = false;
    killContainer(state, c);
  }
  removeContainerRecord(state, c);
  return { ok: true, value: undefined };
}

/** Log a line from the running app (e.g. a request log). */
export function appendContainerLog(
  c: DockerContainer,
  text: string,
  time: number,
  stream: 'out' | 'err' = 'out',
): void {
  c.logs.push({ stream, text, time });
}
