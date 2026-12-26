// The local image store: lookup by reference or id, tagging, and dropping
// untagged images nothing uses (Docker 29 hides them from `docker images`).

import { parseRef } from './refs';
import type { DockerImage, DockerState, RegistryImage } from './types';

/** Find a local image by reference ("hello", "hello:1.0") or id prefix ("2f812dc0", "sha256:2f81..."). */
export function findLocalImage(docker: DockerState, refOrId: string): DockerImage | undefined {
  const r = parseRef(refOrId);
  if (r.ok) {
    const byRef = docker.images.find((img) => img.repoTags.includes(r.value.ref));
    if (byRef) return byRef;
  }
  const id = refOrId.replace(/^sha256:/, '');
  if (/^[0-9a-f]{4,64}$/.test(id)) {
    const matches = docker.images.filter((img) => img.id.startsWith(id));
    if (matches.length === 1) return matches[0];
  }
  return undefined;
}

/** Point `ref` at `image`, moving it off any other image. */
export function tagImage(docker: DockerState, image: DockerImage, ref: string): void {
  for (const other of docker.images) {
    if (other !== image) other.repoTags = other.repoTags.filter((t) => t !== ref);
  }
  if (!image.repoTags.includes(ref)) image.repoTags.push(ref);
  pruneDangling(docker);
}

/** Add an image (or merge tags into an existing one with the same id). Returns the stored image. */
export function addImage(docker: DockerState, image: DockerImage): DockerImage {
  const existing = docker.images.find((i) => i.id === image.id);
  const target = existing ?? image;
  if (!existing) docker.images.push(image);
  const tags = image.repoTags;
  if (existing) for (const t of tags) tagImage(docker, existing, t);
  else {
    image.repoTags = [];
    for (const t of tags) tagImage(docker, image, t);
  }
  for (const l of image.layers)
    if (!l.empty && !docker.contentStore.includes(l.id)) docker.contentStore.push(l.id);
  pruneDangling(docker);
  return target;
}

/** Remove untagged images that no container uses. */
export function pruneDangling(docker: DockerState): void {
  docker.images = docker.images.filter(
    (img) => img.repoTags.length > 0 || docker.containers.some((c) => c.imageId === img.id),
  );
}

export function localFromRegistry(reg: RegistryImage, ref: string, now: number): DockerImage {
  return {
    id: reg.digest,
    repoTags: [ref],
    layers: structuredClone(reg.layers),
    config: structuredClone(reg.config),
    created: now,
    behaviour: structuredClone(reg.behaviour),
    fs: structuredClone(reg.fs),
    binaries: [...reg.binaries],
    configDigest: reg.configDigest,
  };
}

export function registryFromLocal(image: DockerImage, ref: string): RegistryImage {
  return {
    ref,
    digest: image.id,
    layers: structuredClone(image.layers),
    config: structuredClone(image.config),
    behaviour: structuredClone(image.behaviour),
    fs: structuredClone(image.fs),
    binaries: [...image.binaries],
    configDigest: image.configDigest,
  };
}

/** Sizes `docker images` shows: content (compressed) and disk usage (unpacked + compressed). */
export function imageSizes(image: { layers: { sizeBytes: number; compressedBytes: number }[] }): {
  contentSize: number;
  diskUsage: number;
} {
  let unpacked = 0;
  let compressed = 0;
  for (const l of image.layers) {
    unpacked += l.sizeBytes;
    compressed += l.compressedBytes;
  }
  return { contentSize: compressed, diskUsage: unpacked + compressed };
}
