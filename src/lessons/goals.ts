// Reusable building blocks for puzzle goals and rules. Puzzles compose these
// instead of poking at sim internals, so goals read like the brief.

import { normaliseRef } from '../sim/docker/refs';
import type { DockerContainer } from '../sim/docker/types';
import { isPodReady, isTerminating } from '../sim/kinds/pod';
import { tokenize } from '../cli/tokenize';
import { matchesLabelQuery, matchesMap, parseLabelQuery } from '../sim/selectors';
import { endpointAnswers, probeApp } from '../sim/netTools';
import { getObject, listObjects } from '../sim/store';
import type { Labels, Pod, Service, SimState } from '../sim/types';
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

/** Is this Pod owned (as controller) by a ReplicaSet that Deployment `name` owns? */
export function ownedByDeployment(state: SimState, pod: Pod, name: string): boolean {
  const rsRef = pod.metadata.ownerReferences?.find((r) => r.controller && r.kind === 'ReplicaSet');
  const rs = rsRef && getObject(state, 'ReplicaSet', rsRef.name, pod.metadata.namespace);
  return (
    rs?.metadata.ownerReferences?.some((r) => r.controller && r.kind === 'Deployment' && r.name === name) ??
    false
  );
}

/** Live (not terminating) Pods of Deployment `name`. */
export function deploymentPods(state: SimState, name: string): Pod[] {
  return listObjects(state, 'Pod').filter((p) => !isTerminating(p) && ownedByDeployment(state, p, name));
}

/**
 * Every live Pod of Deployment `name` answers HTTP 200 on `port` (an app that
 * calls another one only does when that call works). At least one Pod.
 */
export function deploymentServes(state: SimState, name: string, port: number, path = '/'): boolean {
  const pods = deploymentPods(state, name);
  return (
    pods.length > 0 &&
    pods.every((p) => {
      const a = probeApp(state, p, port, path);
      return a !== 'refused' && a.status === 200;
    })
  );
}

/** `svc` has at least one endpoint, every endpoint is a Pod of Deployment `deployment`, and each answers HTTP 200. */
export function serviceServesDeployment(
  state: SimState,
  svc: Service,
  deployment: string,
  path = '/',
): boolean {
  const answers = endpointAnswers(state, svc, path);
  return (
    answers.length > 0 &&
    answers.every(
      ({ pod, answer }) =>
        ownedByDeployment(state, pod, deployment) && answer !== 'refused' && answer.status === 200,
    )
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

interface PodSelectorGet {
  /** The `-l` / `--selector` value. */
  query: string;
  /** The output has no header line (`-o name` or `--no-headers`). */
  noHeader: boolean;
}

/** A `kubectl get pods` command with a label selector (flags may come anywhere), or undefined. */
function podSelectorGet(command: string): PodSelectorGet | undefined {
  const t = tokenize(command);
  if (!t.ok) return undefined;
  const [tool, ...words] = t.words;
  if (tool !== 'kubectl') return undefined;
  const get = words.indexOf('get');
  if (get < 0) return undefined;
  const after = words.slice(get + 1);
  let query: string | undefined;
  let type: string | undefined;
  let noHeader = false;
  for (let i = 0; i < after.length; i++) {
    const w = after[i]!;
    const next = after[i + 1];
    if (w === '-l' || w === '--selector') query = next;
    else if (w.startsWith('--selector=')) query = w.slice('--selector='.length);
    else if (w.startsWith('-l') && w.length > 2) query = w.slice(2).replace(/^=/, '');
    if ((w === '-o' || w === '--output') && next === 'name') noHeader = true;
    if (w === '-oname' || w === '--output=name' || w === '--no-headers' || w === '--no-headers=true')
      noHeader = true;
    if (w.startsWith('-')) {
      if (FLAGS_WITH_VALUE.test(w)) i++;
      continue;
    }
    // The first word after `get` that isn't a flag or a flag's value is the resource type.
    type ??= w;
  }
  return query !== undefined && type !== undefined && POD_TYPES.test(type) ? { query, noHeader } : undefined;
}

/** The names a kubectl listing printed (none for "No resources found"). */
function listedNames(output: string, noHeader: boolean): string[] {
  const lines = output.split('\n').filter((l) => l.trim() && !l.startsWith('No resources found'));
  const rows = noHeader ? lines : lines[0]?.startsWith('NAME') ? lines.slice(1) : [];
  return rows.map((l) => l.split(/\s+/)[0]!.replace(/^pod\//, ''));
}

/**
 * Did a successful `kubectl get pods -l …` (or `--selector`) list exactly
 * `names`? Judged by what the command printed at the time, so a selector run
 * before the labels were right doesn't count later, and the same selector
 * must still select exactly those Pods now (so a selector that only matched
 * them because they were mislabelled doesn't count either).
 */
export function selectedExactly(ctx: PuzzleContext, names: readonly string[]): boolean {
  const want = [...names].sort().join(',');
  const live = listObjects(ctx.state, 'Pod').filter((p) => !isTerminating(p));
  return ctx.history.some((h) => {
    if (h.exitCode !== 0) return false;
    const get = podSelectorGet(h.command);
    if (!get || listedNames(h.output, get.noHeader).sort().join(',') !== want) return false;
    const reqs = parseLabelQuery(get.query);
    if ('error' in reqs) return false;
    const now = live.filter((p) => matchesLabelQuery(p.metadata.labels, reqs)).map((p) => p.metadata.name);
    return now.sort().join(',') === want;
  });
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
