// Turning the Docker Engine on for a lesson.

import type { SimState } from '../types';
import { baseRegistryImages } from './baseImages';
import { digestOf } from './hash';
import { addImage, localFromRegistry } from './localImages';
import { DEFAULT_PROGRAMS } from './programs';
import { parseRef } from './refs';
import { DEFAULT_NPM_PACKAGES } from './runStep';
import type {
  DockerBehaviour,
  DockerFs,
  DockerImageConfig,
  DockerState,
  NpmPackageInfo,
  ProgramSpec,
  RegistryImage,
} from './types';

/** A lesson-defined registry image, optionally built on top of a base image. */
export interface RegistryImageInput {
  /** e.g. "ghcr.io/acme/shop:1.0" or "acme/web:2". */
  ref: string;
  /** Inherit layers, config, filesystem and behaviour from this registry image. */
  base?: string;
  /** Extra history entries on top of the base (sizeBytes 0 = metadata-only). */
  layers?: { createdBy: string; sizeBytes: number; compressedBytes?: number }[];
  config?: Partial<DockerImageConfig>;
  behaviour?: DockerBehaviour;
  fs?: DockerFs;
  binaries?: string[];
  digest?: string;
}

export interface DockerOptions {
  /** Extra registry images (lesson apps). */
  registryImages?: RegistryImageInput[];
  /**
   * What apps do when started, keyed by script path: an absolute in-image
   * path ("/app/server.js") or a build-context path ("server.js").
   * Default: the fixtures/apps/hello program for "server.js".
   */
  programs?: Record<string, ProgramSpec>;
  /** Registry images already pulled when the lesson starts (e.g. ["node:24-alpine"]). */
  pulled?: string[];
  /** Package info for `npm install` (merged over the defaults). */
  npmPackages?: Record<string, NpmPackageInfo>;
  /** Registry hosts that are always up and accept pushes (no login modelled). */
  teamRegistries?: string[];
  /** The machine's own host name (e.g. "pebble"): curl resolves it to this machine. */
  hostname?: string;
}

export function makeRegistryImage(
  input: RegistryImageInput,
  registry: Record<string, RegistryImage>,
  now: number,
): RegistryImage {
  const ref = parseRef(input.ref);
  if (!ref.ok) throw new Error(`invalid registry image ref ${input.ref}: ${ref.error}`);
  let base: RegistryImage | undefined;
  if (input.base) {
    const b = parseRef(input.base);
    base = b.ok ? registry[b.value.ref] : undefined;
    if (!base) throw new Error(`unknown base image ${input.base}`);
  }
  const extra = (input.layers ?? []).map((l) => ({
    id: digestOf(`layer|${input.ref}|${l.createdBy}`),
    createdBy: l.createdBy,
    sizeBytes: l.sizeBytes,
    compressedBytes: l.compressedBytes ?? Math.round(l.sizeBytes * 0.35),
    created: now - 86_400,
    empty: l.sizeBytes === 0,
  }));
  const digest = input.digest ?? digestOf(`manifest|${ref.value.ref}`);
  return {
    ref: ref.value.ref,
    digest,
    layers: [...structuredClone(base?.layers ?? []), ...extra],
    config: {
      env: [],
      workdir: '/',
      exposedPorts: [],
      ...structuredClone(base?.config),
      ...input.config,
    },
    behaviour: input.behaviour ?? structuredClone(base?.behaviour) ?? { startupLogs: [] },
    fs: { ...structuredClone(base?.fs ?? {}), ...input.fs },
    binaries: input.binaries ?? [...(base?.binaries ?? [])],
    configDigest: digestOf(`config|${digest}`),
  };
}

/** Create `state.docker` (mutates and returns `state`). */
export function enableDocker(state: SimState, options: DockerOptions = {}): SimState {
  const registry: Record<string, RegistryImage> = {};
  for (const img of baseRegistryImages(state.time)) registry[img.ref] = img;
  for (const input of options.registryImages ?? []) {
    const img = makeRegistryImage(input, registry, state.time);
    registry[img.ref] = img;
  }
  const docker: DockerState = {
    images: [],
    containers: [],
    registry,
    seq: 0,
    buildCache: {},
    contentStore: [],
    lastContext: {},
    programs: { ...(options.programs ?? DEFAULT_PROGRAMS) },
    npmPackages: { ...DEFAULT_NPM_PACKAGES, ...options.npmPackages },
    nextEphemeralPort: 32768,
    ...(options.teamRegistries ? { teamRegistries: [...options.teamRegistries] } : {}),
    ...(options.hostname ? { hostname: options.hostname } : {}),
  };
  state.docker = docker;
  for (const ref of options.pulled ?? []) {
    const p = parseRef(ref);
    const reg = p.ok ? registry[p.value.ref] : undefined;
    if (!reg || !p.ok) throw new Error(`enableDocker: unknown image to pre-pull: ${ref}`);
    addImage(docker, localFromRegistry(reg, p.value.ref, state.time));
  }
  return state;
}
