// What the Docker host diagram shows, worked out from sim state (pure, tested).

import { portsCell } from '../../cli/docker/format';
import { imageSizes } from '../../sim/docker/localImages';
import { humanSize } from '../../sim/docker/units';
import type { DockerContainer, DockerImage, DockerLayer, DockerState } from '../../sim/docker/types';

/**
 * One block in an image's layer stack.
 * - base: the layers that came with the FROM image, drawn as one block
 * - new: built by the most recent build of this image
 * - cached: reused from the build cache
 * - pulled: an image pulled from a registry, drawn as one block
 */
export type BlockKind = 'base' | 'new' | 'cached' | 'pulled';

export interface LayerBlock {
  key: string;
  label: string;
  size: string;
  kind: BlockKind;
}

export interface ImageView {
  id: string;
  shortId: string;
  /** "sprout-api:1.0", or "<none>" for an untagged image. */
  name: string;
  otherTags: string[];
  /** Disk usage, as `docker images` shows it. */
  size: string;
  /** Top (newest) first, like a stack. */
  blocks: LayerBlock[];
  /** Metadata-only steps that set image config: "CMD ["node","server.js"]", "EXPOSE 3000". */
  config: string[];
}

export type ContainerTone = 'ok' | 'err' | 'muted';

export interface ContainerView {
  id: string;
  name: string;
  image: string;
  status: string;
  tone: ContainerTone;
  ports: string;
}

export interface DockerModel {
  images: ImageView[];
  containers: ContainerView[];
  /** Images in the registry under the shown host (pushed or provided by the lesson). */
  registry: string[];
}

/** "RUN /bin/sh -c npm install # buildkit" → "RUN npm install". */
export function layerLabel(createdBy: string): string {
  return createdBy
    .replace(/\s+# buildkit$/, '')
    .replace(/^RUN \/bin\/sh -c /, 'RUN ')
    .replace(/^\/bin\/sh -c #\(nop\)\s+/, '')
    .trim();
}

const size = (bytes: number) => humanSize(bytes);
const total = (layers: readonly DockerLayer[]) => layers.reduce((s, l) => s + l.sizeBytes, 0);

function imageBlocks(image: DockerImage): LayerBlock[] {
  if (!image.base) {
    return [
      {
        key: `${image.id}-pulled`,
        label: 'pulled from a registry',
        size: size(total(image.layers)),
        kind: 'pulled',
      },
    ];
  }
  const baseLayers = image.layers.slice(0, image.base.layers);
  const blocks: LayerBlock[] = [
    { key: `${image.id}-base`, label: `FROM ${image.base.ref}`, size: size(total(baseLayers)), kind: 'base' },
  ];
  for (const [i, l] of image.layers.slice(image.base.layers).entries()) {
    if (l.empty) continue;
    blocks.push({
      key: `${image.id}-${i}-${l.id}`,
      label: layerLabel(l.createdBy),
      size: size(l.sizeBytes),
      kind: l.created === image.created ? 'new' : 'cached',
    });
  }
  return blocks.reverse();
}

function imageView(image: DockerImage): ImageView {
  const [name = '<none>', ...otherTags] = image.repoTags;
  const ownLayers = image.base ? image.layers.slice(image.base.layers) : [];
  return {
    id: image.id,
    shortId: image.id.slice(0, 12),
    name,
    otherTags,
    size: size(imageSizes(image).diskUsage),
    blocks: imageBlocks(image),
    config: ownLayers.filter((l) => l.empty).map((l) => layerLabel(l.createdBy)),
  };
}

function containerView(c: DockerContainer): ContainerView {
  const status =
    c.state === 'running' ? 'running' : c.state === 'created' ? 'created' : `exited (${c.exitCode ?? 0})`;
  const tone: ContainerTone =
    c.state === 'running' ? 'ok' : c.state === 'exited' && (c.exitCode ?? 0) !== 0 ? 'err' : 'muted';
  return { id: c.id, name: c.name, image: c.image, status, tone, ports: portsCell(c) };
}

export function dockerModel(docker: DockerState, registryHost?: string): DockerModel {
  return {
    images: docker.images.map(imageView),
    containers: docker.containers.map(containerView),
    registry: registryHost
      ? Object.keys(docker.registry)
          .filter((r) => r.startsWith(`${registryHost}/`))
          .sort()
      : [],
  };
}

/** One sentence per thing, for screen readers. */
export function dockerSummary(model: DockerModel): string {
  const images = model.images.length
    ? model.images
        .map((i) => {
          const counts = (['new', 'cached'] as const)
            .map((k) => [k, i.blocks.filter((b) => b.kind === k).length] as const)
            .filter(([, n]) => n > 0)
            .map(([k, n]) => `${n} ${k}`);
          const n = i.blocks.length;
          return `${i.name} (${n} layer block${n === 1 ? '' : 's'}${counts.length ? `: ${counts.join(', ')}` : ''})`;
        })
        .join(', ')
    : 'none';
  const containers = model.containers.length
    ? model.containers.map((c) => `${c.name} ${c.status}${c.ports ? ` on ${c.ports}` : ''}`).join(', ')
    : 'none';
  const parts = [`Images: ${images}.`, `Containers: ${containers}.`];
  if (model.registry.length) parts.push(`Registry: ${model.registry.join(', ')}.`);
  return parts.join(' ');
}
