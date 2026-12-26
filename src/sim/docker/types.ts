// Types for the simulated Docker Engine (lessons 1-3).

import type { ContainerBehaviour } from '../types';

/** One entry of an image's history: a filesystem layer or a metadata-only step. */
export interface DockerLayer {
  /** 64-hex content id (layer digest). Shown shortened in `docker push`. */
  id: string;
  /** The history line, e.g. "RUN /bin/sh -c npm install # buildkit". */
  createdBy: string;
  /** Uncompressed size (what `docker history` shows). 0 for metadata-only entries. */
  sizeBytes: number;
  /** Compressed size in the content store / registry. */
  compressedBytes: number;
  /** Sim time this layer was created (cached layers keep their original time). */
  created: number;
  /** Metadata-only entry (ENV, CMD, EXPOSE, ...): no filesystem layer. */
  empty: boolean;
  /** Build cache key: parent key + instruction (+ copied file contents). */
  cacheKey?: string;
  /** COPY/ADD layers: the build-context paths this layer copied in. */
  copied?: string[];
  /** `docker history` COMMENT column. Default "buildkit.dockerfile.v0". */
  comment?: string;
}

export interface DockerImageConfig {
  /** "KEY=value" entries. */
  env: string[];
  workdir: string;
  cmd?: string[];
  entrypoint?: string[];
  /** e.g. "3000/tcp". */
  exposedPorts: string[];
  labels?: Record<string, string>;
  user?: string;
  stopSignal?: string;
}

/** A file in an image's filesystem. Directories are keys ending in "/". */
export interface DockerFile {
  content: string;
  /** Build-context path this file was copied from (used to look up programs). */
  source?: string;
}

export type DockerFs = Record<string, DockerFile>;

/**
 * What a process does when it runs, extending the shared ContainerBehaviour
 * with Docker-only details.
 */
export interface DockerBehaviour extends ContainerBehaviour {
  /** Exit code when the stop signal makes the process exit on its own (default 0). */
  stopExitCode?: number;
  /** Logged for every HTTP request (placeholders: ${method}, ${path}, ${clfTime}, env). */
  requestLog?: string;
  /** Serve files from this directory of the image (nginx). */
  staticRoot?: string;
  /** Server name for nginx-style error pages, e.g. "nginx/1.27.5". */
  serverName?: string;
  /** Which stream the startup/exit logs go to. Default "out". */
  logStream?: 'out' | 'err';
  /** Answers the registry HTTP API (/v2/, /v2/_catalog): registry:2. */
  registryApi?: boolean;
  /** Variables (resolved source vars + env) for request-time templates. */
  vars?: Record<string, string>;
}

export interface DockerImage {
  /** Full 64-hex image id (without "sha256:"): the manifest list digest. */
  id: string;
  /** e.g. ["hello:1.0", "hello:latest"] (normalised: "docker.io/library" dropped, tag always present). */
  repoTags: string[];
  /** History entries, oldest first. */
  layers: DockerLayer[];
  config: DockerImageConfig;
  /** Sim time the image was built or pulled. */
  created: number;
  /** Default behaviour of the image's own command (base images). */
  behaviour: DockerBehaviour;
  /** The image's filesystem (only files the simulator cares about). */
  fs: DockerFs;
  /** Executables on $PATH (by basename) and absolute paths that exist. */
  binaries: string[];
  /** Config digest (shown in build output). */
  configDigest: string;
  /** Built images: the FROM image as written, and how many history entries came from it. */
  base?: { ref: string; layers: number };
}

export interface DockerPortBinding {
  /** Host address; "0.0.0.0" means all interfaces (shown with an IPv6 twin). */
  hostIp: string;
  hostPort: number;
  containerPort: number;
  protocol: 'tcp' | 'udp';
}

export interface DockerLogLine {
  stream: 'out' | 'err';
  text: string;
  /** Sim time the line was written. */
  time: number;
}

export interface DockerContainer {
  /** Full 64-hex id. */
  id: string;
  name: string;
  /** The image reference as typed (shown in `docker ps`). */
  image: string;
  imageId: string;
  /** Resolved argv (entrypoint + cmd), shown in `docker ps`. */
  argv: string[];
  created: number;
  state: 'created' | 'running' | 'exited';
  startedAt?: number;
  finishedAt?: number;
  exitCode?: number;
  ports: DockerPortBinding[];
  /** Exposed-but-maybe-unpublished ports from the image ("80/tcp"). */
  exposedPorts: string[];
  /** "KEY=value" entries (image ENV + -e). */
  env: string[];
  logs: DockerLogLine[];
  behaviour: DockerBehaviour;
  /** -d: detached. Foreground runs print logs to the terminal. */
  detached: boolean;
  /** --rm: remove the container when it exits. */
  autoRemove: boolean;
  /** SIGTERM was sent and ignored: SIGKILL at this sim time. */
  killAt?: number;
}

/** An image that exists in the (fake) registry and can be pulled or used in FROM. */
export interface RegistryImage {
  /** Normalised ref: "node:24-alpine", "localhost:5000/hello:1.0". */
  ref: string;
  /** Manifest (list) digest, 64 hex without "sha256:". Also the local image id after a pull. */
  digest: string;
  layers: DockerLayer[];
  config: DockerImageConfig;
  behaviour: DockerBehaviour;
  fs: DockerFs;
  binaries: string[];
  configDigest: string;
}

/** What a lesson's app does when started (keyed by script path in `DockerOptions.programs`). */
export interface ProgramSpec {
  /** Log lines at start; `${VAR}` / `${VAR:-default}` filled from the container env and sourceVars. */
  startupLogs?: string[];
  exitAfterSeconds?: number;
  exitCode?: number;
  exitLogs?: string[];
  /** Default true for node/python apps: PID 1 without a SIGTERM handler. */
  ignoresSigterm?: boolean;
  stopExitCode?: number;
  readyAfterSeconds?: number;
  /** HTTP response body (templated). */
  response?: string;
  /** Ports the app listens on (numbers or templates like "${PORT:-3000}"). */
  listen?: (number | string)[];
  /** Logged per request (templated; ${method} and ${path} available). */
  requestLog?: string;
  /** Modules that must be installed (node_modules / site-packages), else the app crashes at start. */
  requires?: string[];
  /**
   * Environment variables the app needs: when one is unset or empty, the app
   * prints `logs` (to stderr) and exits with `exitCode` (default 1) at once.
   */
  requiresEnv?: { name: string; logs: string[]; exitCode?: number }[];
  /** Variables extracted from the script source: name → regex with one capture group. */
  sourceVars?: Record<string, string>;
  logStream?: 'out' | 'err';
}

/** npm package metadata for `npm install` (how many packages it pulls in, installed size). */
export interface NpmPackageInfo {
  packages: number;
  sizeBytes: number;
}

export interface BuildCacheEntry {
  layerId: string;
  created: number;
  sizeBytes: number;
  compressedBytes: number;
}

export interface DockerState {
  /** The machine's own host name, if the lesson gives it one (curl resolves it locally). */
  hostname?: string;
  /** Local images, in creation order. */
  images: DockerImage[];
  containers: DockerContainer[];
  /** Registry contents keyed by normalised ref ("node:24-alpine", "localhost:5000/hello:1.0"). */
  registry: Record<string, RegistryImage>;
  /** Monotonic counter (builds, ids). */
  seq: number;
  /** BuildKit cache: cache key → layer. */
  buildCache: Record<string, BuildCacheEntry>;
  /** Layer digests already in the local content store (pulled or built). */
  contentStore: string[];
  /** Context file hashes sent by the previous build (drives "transferring context" sizes). */
  lastContext: Record<string, number>;
  /** App behaviour per script path (absolute in-image path or build-context path). */
  programs: Record<string, ProgramSpec>;
  npmPackages: Record<string, NpmPackageInfo>;
  /** Next host port handed out for `-p <containerPort>` / `-P`. */
  nextEphemeralPort: number;
  /** Registry hosts that are always reachable and accept pushes (a lesson's team registry). */
  teamRegistries?: string[];
}

export type DockerResult<T> = { ok: true; value: T } | { ok: false; error: string };
