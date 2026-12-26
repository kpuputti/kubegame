import { useMemo } from 'react';
import type { SimState } from '../../sim/types';
import styles from './DockerDiagram.module.css';
import { dockerModel, dockerSummary, type BlockKind } from './layout';

export interface DockerDiagramProps {
  state: SimState;
  /** Name of the machine Docker runs on, e.g. "pebble". */
  host?: string;
  /** Show the images a registry holds under this host (e.g. "registry.sproutwise.example"). */
  registry?: string;
  className?: string;
}

const KIND_LABEL: Record<BlockKind, string> = {
  base: 'base image',
  new: 'built',
  cached: 'cached',
  pulled: 'pulled',
};

/** The Docker host: images as layer stacks, containers with their state and ports. */
export function DockerDiagram({ state, host = 'Docker host', registry, className }: DockerDiagramProps) {
  const model = useMemo(
    () => (state.docker ? dockerModel(state.docker, registry) : undefined),
    [state.docker, registry],
  );
  if (!model) return null;
  const summary = dockerSummary(model);
  const kinds = new Set(model.images.flatMap((i) => i.blocks.map((b) => b.kind)));
  return (
    <div className={`${styles.wrap} ${className ?? ''}`} role="img" aria-label={`${host}. ${summary}`}>
      <div className={styles.host} aria-hidden="true">
        <div className={styles.hostName}>{host}</div>
        <div className={styles.columns}>
          <section className={styles.column}>
            <h3 className={styles.heading}>Images</h3>
            {model.images.length === 0 && <p className={styles.empty}>No images yet</p>}
            <div className={styles.images}>
              {model.images.map((img) => (
                <div key={img.id} className={styles.image}>
                  <div className={styles.imageName}>{img.name}</div>
                  {img.otherTags.length > 0 && (
                    <div className={styles.tags}>also {img.otherTags.join(', ')}</div>
                  )}
                  {img.config.length > 0 && (
                    <ul className={styles.config}>
                      {img.config.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  )}
                  <ol className={styles.stack}>
                    {img.blocks.map((b) => (
                      <li key={b.key} className={`${styles.block} ${styles[b.kind]}`}>
                        <span className={styles.blockLabel}>{b.label}</span>
                        <span className={styles.blockSize}>{b.size}</span>
                      </li>
                    ))}
                  </ol>
                  <div className={styles.imageMeta}>
                    {img.shortId} · {img.size} on disk
                  </div>
                </div>
              ))}
            </div>
          </section>
          <section className={styles.column}>
            <h3 className={styles.heading}>Containers</h3>
            {model.containers.length === 0 && <p className={styles.empty}>No containers yet</p>}
            <div className={styles.containers}>
              {model.containers.map((c) => (
                <div key={c.id} className={`${styles.container} ${styles[`tone_${c.tone}`]}`}>
                  <div className={styles.containerHead}>
                    <span className={styles.containerName}>{c.name}</span>
                    <span className={styles.status}>{c.status}</span>
                  </div>
                  <div className={styles.containerImage}>{c.image}</div>
                  {c.ports && <div className={styles.ports}>{c.ports}</div>}
                </div>
              ))}
            </div>
          </section>
        </div>
        {kinds.size > 0 && (
          <div className={styles.legend}>
            {(['base', 'cached', 'new', 'pulled'] as const)
              .filter((k) => kinds.has(k))
              .map((k) => (
                <span key={k} className={`${styles.legendItem} ${styles[k]}`}>
                  {KIND_LABEL[k]}
                </span>
              ))}
          </div>
        )}
      </div>
      {registry && (
        <div className={styles.registry} aria-hidden="true">
          <div className={styles.hostName}>{registry}</div>
          {model.registry.length === 0 ? (
            <p className={styles.empty}>Nothing pushed yet</p>
          ) : (
            <ul className={styles.registryList}>
              {model.registry.map((r) => (
                <li key={r}>{r.slice(registry.length + 1)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
