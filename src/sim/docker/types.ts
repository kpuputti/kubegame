// Types for the simulated Docker Engine (lessons 1-3).

import type { ContainerBehaviour } from '../types';

export interface DockerLayer {
  /** Short content id shown in `docker history` / push output. */
  id: string;
  /** The Dockerfile line that created it, e.g. "RUN npm install". */
  createdBy: string;
  sizeBytes: number;
  /** Build cache key: parent key + instruction + copied file contents. */
  cacheKey: string;
}

export interface DockerImageConfig {
  env: string[];
  workdir: string;
  cmd?: string[];
  entrypoint?: string[];
  exposedPorts: string[];
}

export interface DockerImage {
  /** Full 64-hex image id (without "sha256:"). */
  id: string;
  /** e.g. ["hello:1.0", "hello:latest"]. */
  repoTags: string[];
  layers: DockerLayer[];
  config: DockerImageConfig;
  /** Sim time the image was built or pulled. */
  created: number;
  /** What the container does when started (from the app files / base image). */
  behaviour: ContainerBehaviour;
}

export interface DockerPortBinding {
  hostPort: number;
  containerPort: number;
  protocol: 'tcp' | 'udp';
}

export interface DockerContainer {
  id: string;
  name: string;
  /** The image reference as typed (shown in `docker ps`). */
  image: string;
  imageId: string;
  /** Command shown in `docker ps`, e.g. "docker-entrypoint.s…". */
  command: string;
  created: number;
  state: 'created' | 'running' | 'exited';
  startedAt?: number;
  finishedAt?: number;
  exitCode?: number;
  ports: DockerPortBinding[];
  env: string[];
  logs: string[];
  behaviour: ContainerBehaviour;
  /** -d: detached. Foreground runs print logs to the terminal. */
  detached: boolean;
}

/** An image that exists in the (fake) registry and can be pulled or used in FROM. */
export interface RegistryImage {
  ref: string;
  layers: { id: string; sizeBytes: number; createdBy: string }[];
  config: DockerImageConfig;
  behaviour: ContainerBehaviour;
  digest: string;
}

export interface DockerState {
  images: DockerImage[];
  containers: DockerContainer[];
  /** Registry contents keyed by full ref ("node:24-alpine", "localhost:5000/hello:1.0"). */
  registry: Record<string, RegistryImage>;
  /** Monotonic counter for container names/ids. */
  seq: number;
}
