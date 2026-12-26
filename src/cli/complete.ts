// Tab completion for the lesson terminal: commands, subcommands, flags,
// resource types and names, workspace files, Docker images and containers.
// Completes the last word of the line (the cursor is always at the end).

import { KINDS, resolveResource } from '../sim/kinds/registry';
import { listObjects } from '../sim/store';
import type { SimState } from '../sim/types';
import { BUILTINS, listDir, workspacePath } from './builtins';
import { KUBECTL_COMMANDS } from './kubectl';
import type { CommandContext } from './types';

export interface Completion {
  /** Index in the line where the replaced word starts. */
  start: number;
  /** Full replacement words that start with the typed prefix, sorted. */
  candidates: string[];
}

const KUBECTL_FLAGS: Record<string, string[]> = {
  get: [
    '--output',
    '-o',
    '--selector',
    '-l',
    '--show-labels',
    '--watch',
    '--field-selector',
    '--all-namespaces',
    '-A',
    '--no-headers',
  ],
  describe: ['--selector', '-l'],
  apply: ['--filename', '-f', '--dry-run'],
  create: ['--filename', '-f', '--image', '--replicas', '--port', '--dry-run', '--output', '-o', '--tcp'],
  run: [
    '--image',
    '--restart',
    '--port',
    '--labels',
    '--env',
    '--command',
    '--rm',
    '-i',
    '--stdin',
    '-t',
    '--tty',
    '--dry-run',
    '--output',
    '-o',
  ],
  expose: ['--port', '--target-port', '--type', '--name', '--selector'],
  scale: ['--replicas'],
  delete: [
    '--filename',
    '-f',
    '--selector',
    '-l',
    '--all',
    '--grace-period',
    '--force',
    '--ignore-not-found',
    '--wait',
  ],
  logs: ['--previous', '-p', '--container', '-c', '--tail'],
  label: ['--overwrite'],
  annotate: ['--overwrite'],
  set: [],
  rollout: ['--to-revision', '--timeout', '--revision'],
  explain: ['--recursive'],
};
const GLOBAL_FLAGS = ['--namespace', '-n', '--help', '-h'];
const OUTPUT_FORMATS = ['wide', 'yaml', 'json', 'name'];
const ROLLOUT_SUBCOMMANDS = ['history', 'pause', 'restart', 'resume', 'status', 'undo'];
const RESTART_POLICIES = ['Always', 'OnFailure', 'Never'];
const SERVICE_TYPES = ['ClusterIP', 'NodePort'];

const DOCKER_COMMANDS = [
  'build',
  'history',
  'images',
  'logs',
  'ps',
  'pull',
  'push',
  'rm',
  'run',
  'stop',
  'tag',
];
const DOCKER_FLAGS: Record<string, string[]> = {
  build: ['--tag', '-t', '--file', '-f', '--no-cache', '--progress'],
  run: ['--detach', '-d', '--publish', '-p', '--name', '--env', '-e', '--rm', '-it', '-P'],
  ps: ['--all', '-a', '--quiet', '-q'],
  logs: ['--follow', '-f', '--tail', '--timestamps'],
  stop: ['--time', '-t'],
  rm: ['--force', '-f'],
  images: ['--all', '-a', '--quiet', '-q'],
};

/** Resource words kubectl accepts, as offered in completion (plural names). */
function resourceWords(): string[] {
  return KINDS.map((k) => k.plural);
}

function objectNames(state: SimState, typed: string, namespace: string): string[] {
  const info = resolveResource(typed);
  if (!info) return [];
  return listObjects(state, info.kind, info.namespaced ? namespace : undefined).map((o) => o.metadata.name);
}

/** Workspace file and directory paths matching a partial path ("dep" → "deploy.yaml", "k8s/"). */
function pathCandidates(files: Record<string, string>, partial: string): string[] {
  const slash = partial.lastIndexOf('/');
  const dirPart = slash >= 0 ? partial.slice(0, slash + 1) : '';
  const dir = workspacePath(dirPart || '.');
  if (dir === undefined) return [];
  const names = listDir(files, dir) ?? [];
  return names.map((n) => {
    const full = dir ? `${dir}/${n}` : n;
    const isDir = !(full in files);
    return `${dirPart}${n}${isDir ? '/' : ''}`;
  });
}

function words(line: string): { done: string[]; current: string; start: number } {
  const m = /(\S*)$/.exec(line)!;
  const current = m[1]!;
  const start = line.length - current.length;
  const done = line.slice(0, start).trim().split(/\s+/).filter(Boolean);
  return { done, current, start };
}

/** Positional (non-flag) words after `skip` leading words, dropping values of flags that take one. */
function positionals(done: string[], skip: number, withValue: Set<string>): string[] {
  const out: string[] = [];
  for (let i = skip; i < done.length; i++) {
    const w = done[i]!;
    if (w.startsWith('-')) {
      if (!w.includes('=') && withValue.has(w)) i++;
      continue;
    }
    out.push(w);
  }
  return out;
}

const KUBECTL_VALUE_FLAGS = new Set([
  '-o',
  '--output',
  '-l',
  '--selector',
  '-f',
  '--filename',
  '-n',
  '--namespace',
  '--image',
  '--replicas',
  '--port',
  '--target-port',
  '--type',
  '--name',
  '--restart',
  '--labels',
  '--env',
  '-c',
  '--container',
  '--tail',
  '--grace-period',
  '--to-revision',
  '--timeout',
  '--field-selector',
  '--tcp',
]);
const DOCKER_VALUE_FLAGS = new Set([
  '-t',
  '--tag',
  '--file',
  '-p',
  '--publish',
  '--name',
  '-e',
  '--env',
  '--tail',
  '--time',
  '--progress',
]);

function namespaceOf(done: string[]): string {
  const i = done.findIndex((w) => w === '-n' || w === '--namespace');
  if (i >= 0 && done[i + 1]) return done[i + 1]!;
  const eq = done.find((w) => w.startsWith('--namespace='));
  return eq ? eq.slice('--namespace='.length) : 'default';
}

function kubectlCandidates(state: SimState, done: string[], current: string): string[] {
  const prev = done.at(-1);
  if (prev === '-f' || prev === '--filename') return pathCandidates(state.files, current);
  if (prev === '-o' || prev === '--output') return OUTPUT_FORMATS;
  if (prev === '--restart') return RESTART_POLICIES;
  if (prev === '--type') return SERVICE_TYPES;
  if (prev === '-n' || prev === '--namespace') return ['default'];
  const pos = positionals(done, 1, KUBECTL_VALUE_FLAGS);
  const sub = pos[0];
  if (current.startsWith('-')) return [...(sub ? (KUBECTL_FLAGS[sub] ?? []) : []), ...GLOBAL_FLAGS];
  if (!sub) return Object.keys(KUBECTL_COMMANDS);
  const ns = namespaceOf(done);
  const args = pos.slice(1);
  const typeSlashName = (): string[] => {
    const [type, partial] = current.split('/', 2);
    if (partial === undefined) return [];
    return objectNames(state, type!, ns).map((n) => `${type}/${n}`);
  };
  switch (sub) {
    case 'get':
    case 'describe':
    case 'delete':
    case 'label':
    case 'annotate':
    case 'scale':
      if (current.includes('/')) return typeSlashName();
      if (args.length === 0) return resourceWords();
      if (args[0]!.includes('/')) return [];
      return objectNames(state, args[0]!, ns);
    case 'explain':
      return args.length === 0 ? resourceWords() : [];
    case 'logs':
      if (args.length === 0) return objectNames(state, 'pods', ns);
      return [];
    case 'rollout':
      if (args.length === 0) return ROLLOUT_SUBCOMMANDS;
      if (current.includes('/')) return typeSlashName();
      if (args.length === 1)
        return ['deployment', ...objectNames(state, 'deployments', ns).map((n) => `deployment/${n}`)];
      if (args.length === 2 && !args[1]!.includes('/')) return objectNames(state, args[1]!, ns);
      return [];
    case 'set':
      if (args.length === 0) return ['image'];
      if (current.includes('/')) return typeSlashName();
      if (args.length === 1) return objectNames(state, 'deployments', ns).map((n) => `deployment/${n}`);
      return [];
    case 'create':
      return args.length === 0
        ? ['deployment', 'service']
        : args[0] === 'service' && args.length === 1
          ? ['clusterip', 'nodeport']
          : [];
    case 'expose':
      if (current.includes('/')) return typeSlashName();
      if (args.length === 0)
        return ['deployment', ...objectNames(state, 'deployments', ns).map((n) => `deployment/${n}`)];
      if (args.length === 1 && !args[0]!.includes('/')) return objectNames(state, args[0]!, ns);
      return [];
    default:
      return [];
  }
}

function dockerCandidates(state: SimState, done: string[], current: string): string[] {
  const docker = state.docker;
  const sub = positionals(done, 1, DOCKER_VALUE_FLAGS)[0];
  if (current.startsWith('-')) return sub ? (DOCKER_FLAGS[sub] ?? []) : [];
  if (!sub) return DOCKER_COMMANDS;
  const prev = done.at(-1);
  if (sub === 'build' && (prev === '-f' || prev === '--file')) return pathCandidates(state.files, current);
  if (prev && DOCKER_VALUE_FLAGS.has(prev)) return [];
  // `-t` is a value flag for build but a boolean for stop; build's -f/--file also takes a value.
  const valueFlags = sub === 'build' ? new Set([...DOCKER_VALUE_FLAGS, '-f']) : DOCKER_VALUE_FLAGS;
  const pos = positionals(done, 1, valueFlags);
  const images = (docker?.images ?? []).flatMap((i) => i.repoTags);
  const containers = docker?.containers ?? [];
  const args = pos.slice(1);
  switch (sub) {
    case 'run':
    case 'history':
    case 'push':
    case 'tag':
      return args.length === 0 ? images : [];
    case 'pull':
      return [];
    case 'logs':
    case 'stop':
      return containers.filter((c) => sub === 'logs' || c.state === 'running').map((c) => c.name);
    case 'rm':
      return containers.map((c) => c.name);
    case 'build':
      return ['.', ...pathCandidates(state.files, current).filter((p) => p.endsWith('/'))];
    default:
      return [];
  }
}

export function complete(line: string, context: CommandContext): Completion {
  const { state } = context;
  const { done, current, start } = words(line);
  let candidates: string[];
  if (done.length === 0) {
    candidates = [
      ...(context.enabled?.kubectl === false ? [] : ['kubectl']),
      ...(state.docker && context.enabled?.docker !== false ? ['docker'] : []),
      ...Object.keys(BUILTINS),
    ];
  } else if (done[0] === 'kubectl') {
    candidates = context.enabled?.kubectl === false ? [] : kubectlCandidates(state, done, current);
  } else if (done[0] === 'docker') {
    candidates =
      state.docker && context.enabled?.docker !== false ? dockerCandidates(state, done, current) : [];
  } else if (done[0] === 'cat' || done[0] === 'ls') {
    candidates = pathCandidates(state.files, current);
  } else {
    candidates = [];
  }
  const unique = [...new Set(candidates.filter((c) => c.startsWith(current)))].sort();
  return { start, candidates: unique };
}

/** The longest common prefix of the candidates (what Tab inserts when there are several). */
export function commonPrefix(candidates: string[]): string {
  if (!candidates.length) return '';
  let prefix = candidates[0]!;
  for (const c of candidates.slice(1)) {
    while (!c.startsWith(prefix)) prefix = prefix.slice(0, -1);
  }
  return prefix;
}
