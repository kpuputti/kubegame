// Reusable building blocks for puzzle goals and rules. Puzzles compose these
// instead of poking at sim internals, so goals read like the brief.

import { normaliseRef } from '../sim/docker/refs';
import type { DockerContainer } from '../sim/docker/types';
import { isPodReady, isTerminating } from '../sim/kinds/pod';
import { tokenize } from '../cli/tokenize';
import { matchesMap } from '../sim/selectors';
import { getObject, listObjects } from '../sim/store';
import type { Labels, Pod, SimState } from '../sim/types';
import type { PuzzleContext, Rule } from './types';

/** Pods (not terminating) whose labels include all of `labels`. */
export function podsWith(state: SimState, labels: Labels): Pod[] {
  return listObjects(state, 'Pod').filter((p) => !isTerminating(p) && matchesMap(p.metadata.labels, labels));
}

export function readyPodsWith(state: SimState, labels: Labels): Pod[] {
  return podsWith(state, labels).filter(isPodReady);
}

export function deploymentReady(state: SimState, name: string, replicas: number): boolean {
  const d = getObject(state, 'Deployment', name);
  if (!d) return false;
  return (
    d.spec.replicas === replicas &&
    (d.status?.readyReplicas ?? 0) === replicas &&
    (d.status?.updatedReplicas ?? 0) === replicas &&
    (d.status?.replicas ?? 0) === replicas
  );
}

/** The node's Ready condition is True (what `kubectl get nodes` shows as Ready). */
export function nodeReady(state: SimState, name: string): boolean {
  return getObject(state, 'Node', name)?.status.conditions.find((c) => c.type === 'Ready')?.status === 'True';
}

/** Did any command so far match? (Successful commands only.) */
export function ran(ctx: PuzzleContext, pattern: RegExp): boolean {
  return ctx.history.some((h) => h.exitCode === 0 && pattern.test(h.command));
}

const POD_TYPES = /^(pods?|po)$/;
const FLAGS_WITH_VALUE = /^(-[lno]|--selector|--namespace|--output|--field-selector)$/;

/** Is this a `kubectl get pods` command with a label selector (flags may come anywhere)? */
function isPodSelectorGet(command: string): boolean {
  const t = tokenize(command);
  if (!t.ok) return false;
  const [tool, ...words] = t.words;
  if (tool !== 'kubectl') return false;
  const get = words.indexOf('get');
  if (get < 0) return false;
  const after = words.slice(get + 1);
  const hasSelector = after.some(
    (w) =>
      w === '-l' || w === '--selector' || w.startsWith('--selector=') || (w.startsWith('-l') && w.length > 2),
  );
  // The first word after `get` that isn't a flag or a flag's value is the resource type.
  for (let i = 0; i < after.length; i++) {
    const w = after[i]!;
    if (w.startsWith('-')) {
      if (FLAGS_WITH_VALUE.test(w)) i++;
      continue;
    }
    return hasSelector && POD_TYPES.test(w);
  }
  return false;
}

/** The names in the NAME column of a kubectl table (none for "No resources found"). */
function listedNames(output: string): string[] {
  const lines = output.split('\n').filter((l) => l.trim());
  if (!lines[0]?.startsWith('NAME')) return [];
  return lines.slice(1).map((l) => l.split(/\s+/)[0]!.replace(/^pod\//, ''));
}

/**
 * Did a successful `kubectl get pods -l …` (or `--selector`) list exactly
 * `names`? Judged by what the command printed at the time, so a selector run
 * before the labels were right doesn't count later.
 */
export function selectedExactly(ctx: PuzzleContext, names: readonly string[]): boolean {
  const want = [...names].sort().join(',');
  return ctx.history.some(
    (h) => h.exitCode === 0 && isPodSelectorGet(h.command) && listedNames(h.output).sort().join(',') === want,
  );
}

export const noManualPodDeletes: Rule = {
  id: 'no-pod-deletes',
  label: "Don't delete Pods by hand",
  broken: ({ history }) =>
    history.some((h) => h.calls.some((c) => c.verb === 'delete' && c.kind === 'Pod'))
      ? 'You deleted a Pod by hand. Press Reset and let the controllers do the work.'
      : undefined,
};

/** Objects must be created and changed with `kubectl apply -f`. Reading, deleting and failed commands are fine. */
export const useAManifest: Rule = {
  id: 'use-manifest',
  label: 'Create and change objects with a manifest (kubectl apply -f)',
  broken: ({ history }) => {
    const imperative = history.find(
      (h) =>
        h.exitCode === 0 &&
        h.calls.some((c) => c.verb !== 'get' && c.verb !== 'list' && c.verb !== 'delete') &&
        !/^kubectl\s+apply\b/.test(h.command),
    );
    return imperative
      ? `\`${imperative.command}\` changed the cluster without a manifest. Press Reset and use kubectl apply -f.`
      : undefined;
  },
};

// ---------------------------------------------------------------- Docker

/** Containers on the Docker machine started from `image` (any way of writing the name). */
export function containersOf(state: SimState, image: string): DockerContainer[] {
  const want = normaliseRef(image);
  return (state.docker?.containers ?? []).filter((c) => normaliseRef(c.image) === want);
}

export function container(state: SimState, name: string): DockerContainer | undefined {
  return state.docker?.containers.find((c) => c.name === name);
}

/** Exited with code 0. */
export function finishedOk(c: DockerContainer | undefined): boolean {
  return c?.state === 'exited' && (c.exitCode ?? 0) === 0;
}

export function running(c: DockerContainer | undefined): boolean {
  return c?.state === 'running';
}

/** The container publishes `containerPort` on host port `hostPort` (any host address). */
export function publishes(c: DockerContainer | undefined, hostPort: number, containerPort: number): boolean {
  return !!c?.ports.some((p) => p.hostPort === hostPort && p.containerPort === containerPort);
}

/** Like `publishes`, but TCP on all host addresses only (no `127.0.0.1:` prefix, no `/udp`), so other machines can reach it. */
export function publishesToNetwork(
  c: DockerContainer | undefined,
  hostPort: number,
  containerPort: number,
): boolean {
  return !!c?.ports.some(
    (p) =>
      p.hostPort === hostPort &&
      p.containerPort === containerPort &&
      p.protocol === 'tcp' &&
      ['0.0.0.0', '::', ''].includes(p.hostIp),
  );
}

/** The value of an environment variable in the container (image ENV or -e), if set. */
export function envOf(c: DockerContainer | undefined, name: string): string | undefined {
  const entry = c?.env.findLast((e) => e.startsWith(`${name}=`));
  return entry?.slice(name.length + 1);
}
