// Reusable building blocks for puzzle goals and rules. Puzzles compose these
// instead of poking at sim internals, so goals read like the brief.

import { normaliseRef } from '../sim/docker/refs';
import type { DockerContainer } from '../sim/docker/types';
import { isPodReady, isTerminating } from '../sim/kinds/pod';
import { tokenize } from '../cli/tokenize';
import { matchesLabelQuery, matchesMap, parseLabelQuery, type QueryRequirement } from '../sim/selectors';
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

/**
 * The label selectors of successful `kubectl get pods -l …` (or `--selector`)
 * commands so far, parsed. Selectors kubectl would reject are left out.
 */
export function podSelectorsUsed(ctx: PuzzleContext): QueryRequirement[][] {
  const out: QueryRequirement[][] = [];
  for (const h of ctx.history) {
    if (h.exitCode !== 0) continue;
    const t = tokenize(h.command);
    if (!t.ok) continue;
    const [tool, verb, kind, ...rest] = t.words;
    if (tool !== 'kubectl' || verb !== 'get' || !/^(pods?|po)$/.test(kind ?? '')) continue;
    for (let i = 0; i < rest.length; i++) {
      const w = rest[i]!;
      let query: string | undefined;
      if (w === '-l' || w === '--selector') query = rest[i + 1];
      else if (w.startsWith('--selector=')) query = w.slice('--selector='.length);
      else if (w.startsWith('-l') && w.length > 2) query = w.slice(2).replace(/^=/, '');
      if (query === undefined) continue;
      const parsed = parseLabelQuery(query);
      if (!('error' in parsed)) out.push(parsed);
    }
  }
  return out;
}

/** Did a `kubectl get pods -l …` so far use a selector that, on the current state, matches exactly `names`? */
export function selectedExactly(ctx: PuzzleContext, names: readonly string[]): boolean {
  const want = [...names].sort().join(',');
  const pods = listObjects(ctx.state, 'Pod').filter((p) => !isTerminating(p));
  return podSelectorsUsed(ctx).some(
    (reqs) =>
      pods
        .filter((p) => matchesLabelQuery(p.metadata.labels, reqs))
        .map((p) => p.metadata.name)
        .sort()
        .join(',') === want,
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
