// Pulling from and pushing to the fake registries. "docker.io" holds the
// base images (read-only: pushing there is denied, there is no login).
// "localhost:<port>" registries work while a registry:2 container
// publishes that port. A lesson's team registries (DockerState.teamRegistries)
// are always up and accept pushes, as if already logged in.

import type { SimState } from '../types';
import { digestOf } from './hash';
import { addImage, findLocalImage, localFromRegistry, registryFromLocal } from './localImages';
import { parseRef, type ImageRef } from './refs';
import type { DockerImage, DockerState } from './types';

export type Outcome<T> = { ok: true; value: T } | { ok: false; error: string; lines?: string[] };

type HostStatus =
  { kind: 'hub' } | { kind: 'local'; up: boolean; port: number } | { kind: 'team' } | { kind: 'other' };

function hostStatus(docker: DockerState, host: string): HostStatus {
  if (host === 'docker.io') return { kind: 'hub' };
  if (docker.teamRegistries?.includes(host)) return { kind: 'team' };
  const m = /^(localhost|127\.0\.0\.1):(\d+)$/.exec(host);
  if (!m) return { kind: 'other' };
  const port = Number(m[2]);
  const up = docker.containers.some(
    (c) => c.state === 'running' && c.behaviour.registryApi && c.ports.some((p) => p.hostPort === port),
  );
  return { kind: 'local', up, port };
}

function refusedMessage(ref: ImageRef): string {
  const port = ref.host.split(':')[1];
  return `failed to resolve reference "${ref.full}": failed to do request: Head "http://${ref.host}/v2/${ref.path}/manifests/${ref.tag}": dial tcp [::1]:${port}: connect: connection refused`;
}

export interface PullSuccess {
  ref: ImageRef;
  image: DockerImage;
  upToDate: boolean;
  /** Layer digests that had to be downloaded. */
  newLayers: string[];
  /** Layer digests the machine already had (real Docker prints "Already exists" for them). */
  existingLayers: string[];
  digest: string;
}

/** Errors are the daemon's message (the CLI prefixes "Error response from daemon: "). */
export function pullImage(state: SimState, input: string): Outcome<PullSuccess> {
  const docker = state.docker!;
  const parsed = parseRef(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const ref = parsed.value;
  const host = hostStatus(docker, ref.host);
  if (host.kind === 'local' && !host.up) return { ok: false, error: refusedMessage(ref) };
  const reg = docker.registry[ref.ref];
  if (!reg) {
    const repoExists = Object.values(docker.registry).some(
      (r) => parseRef(r.ref).ok && r.ref.startsWith(`${ref.repo}:`),
    );
    if (host.kind === 'local' || host.kind === 'team' || repoExists) {
      return { ok: false, error: `failed to resolve reference "${ref.full}": ${ref.full}: not found` };
    }
    const shown = ref.host === 'docker.io' ? ref.repo : `${ref.host}/${ref.path}`;
    return {
      ok: false,
      error: `pull access denied for ${shown}, repository does not exist or may require 'docker login'`,
    };
  }
  const local = findLocalImage(docker, ref.ref);
  if (local && local.id === reg.digest) {
    return {
      ok: true,
      value: { ref, image: local, upToDate: true, newLayers: [], existingLayers: [], digest: reg.digest },
    };
  }
  // The same image still here under another name: real Docker prints no layer lines
  // (fixtures/real/docker/pull.txt); otherwise layers it has say "Already exists".
  const sameImage = docker.images.some((i) => i.id === reg.digest);
  const filled = sameImage ? [] : reg.layers.filter((l) => !l.empty);
  const newLayers = filled.filter((l) => !docker.contentStore.includes(l.id)).map((l) => l.id);
  const existingLayers = filled.filter((l) => docker.contentStore.includes(l.id)).map((l) => l.id);
  const image = addImage(docker, localFromRegistry(reg, ref.ref, state.time));
  return { ok: true, value: { ref, image, upToDate: false, newLayers, existingLayers, digest: reg.digest } };
}

export interface PushSuccess {
  /** "localhost:5000/hello" / "docker.io/library/hello". */
  repository: string;
  tag: string;
  /**
   * Blobs in push order with whether this repository already had them.
   * `shared` marks the attestation config blob, the same in every image
   * (real Docker prints "Already exists" for it instead of "Layer already exists").
   */
  blobs: { id: string; existed: boolean; shared?: boolean }[];
  digest: string;
  /** Manifest list size in bytes. */
  size: number;
}

/**
 * The attestation manifest's config blob. Real Docker 29 pushes the same
 * digest for every image (fixtures/real/docker/push-repos.txt), so a second
 * push to a repository finds it there already.
 */
const ATTESTATION_BLOB = digestOf('attestation-config');

/** The Docker Hub refusal for an unauthenticated push (fixtures/real/docker/push-repos.txt). */
export const HUB_PUSH_DENIED =
  'push access denied, repository does not exist or may require authorization: server message: insufficient_scope: authorization failed';

export function pushImage(state: SimState, input: string): Outcome<PushSuccess> {
  const docker = state.docker!;
  const parsed = parseRef(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const ref = parsed.value;
  const image = findLocalImage(docker, ref.ref);
  if (!image || !image.repoTags.includes(ref.ref)) {
    return { ok: false, error: `An image does not exist locally with the tag: ${input.trim()}` };
  }
  const repository = `${ref.host}/${ref.path}`;
  const refersTo = `The push refers to repository [${repository}]`;
  const layerBlobs = image.layers
    .filter((l) => !l.empty)
    .map((l) => l.id)
    .reverse();
  const blobs = [...layerBlobs, image.configDigest, ATTESTATION_BLOB];
  const host = hostStatus(docker, ref.host);
  if (host.kind === 'hub' || host.kind === 'other') {
    return {
      ok: false,
      lines: [refersTo, ...blobs.map((b) => `${b.slice(0, 12)}: Waiting`)],
      error: HUB_PUSH_DENIED,
    };
  }
  if (host.kind === 'local' && !host.up) {
    return {
      ok: false,
      lines: [refersTo],
      error: `Get "http://${ref.host}/v2/": dial tcp [::1]:${host.port}: connect: connection refused`,
    };
  }
  // Registries check blobs per repository: a layer another repository on the
  // same registry has still uploads again (real Docker sometimes mounts it
  // across instead: not modelled, see SIMPLIFICATIONS).
  const known = new Set<string>();
  for (const r of Object.values(docker.registry)) {
    if (!r.ref.startsWith(`${repository}:`)) continue;
    for (const l of r.layers) known.add(l.id);
    known.add(r.configDigest);
    known.add(ATTESTATION_BLOB);
  }
  docker.registry[ref.ref] = registryFromLocal(image, ref.ref);
  return {
    ok: true,
    value: {
      repository,
      tag: ref.tag,
      blobs: blobs.map((id) => ({
        id,
        existed: known.has(id),
        ...(id === ATTESTATION_BLOB ? { shared: true } : {}),
      })),
      digest: image.id,
      size: 856,
    },
  };
}

/** Repositories and tags stored in the registry published on `hostPort` (for /v2/_catalog). */
export function registryCatalog(docker: DockerState, hostPort: number): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const r of Object.values(docker.registry)) {
    const p = parseRef(r.ref);
    if (!p.ok) continue;
    const m = /:(\d+)$/.exec(p.value.host);
    if (!m || Number(m[1]) !== hostPort) continue;
    (out[p.value.path] ??= []).push(p.value.tag);
  }
  return out;
}

/** Drop everything stored in a local registry (its container was removed). */
export function clearLocalRegistry(docker: DockerState, hostPort: number): void {
  for (const key of Object.keys(docker.registry)) {
    const p = parseRef(key);
    if (
      p.ok &&
      /^(localhost|127\.0\.0\.1):\d+$/.test(p.value.host) &&
      p.value.host.endsWith(`:${hostPort}`)
    ) {
      delete docker.registry[key];
    }
  }
}
