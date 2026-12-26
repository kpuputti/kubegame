import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SimState } from '../../sim/types';
import styles from './ClusterDiagram.module.css';
import { layoutCluster, POD_H, POD_W, type DiagramModel, type PodView, type Tone } from './layout';
import { RequestDots } from './RequestDots';

export interface ClusterDiagramProps {
  state: SimState;
  /** Animate request dots from Services to pods. */
  showRequests?: boolean;
  /** Drawn above the cluster (the control plane layer). */
  overlay?: ReactNode;
  className?: string;
}

const MIN_SCALE = 0.72;
const MAX_SCALE = 1.2;

export const TONE_VAR: Record<Tone, string> = {
  ok: 'var(--ok)',
  warn: 'var(--warn)',
  err: 'var(--err)',
  info: 'var(--info)',
  muted: 'var(--muted)',
};

export function hueColor(hue: number, alpha = 1): string {
  return `hsl(${hue} 70% 66% / ${alpha})`;
}

function summary(model: DiagramModel): string {
  const nodes = model.nodes
    .map((n) => {
      const pods = model.pods.filter((p) => p.nodeName === n.name);
      return `${n.name} (${n.ready ? 'Ready' : 'NotReady'}): ${pods.length ? pods.map((p) => `${p.name} ${p.status}`).join(', ') : 'no pods'}`;
    })
    .join('. ');
  const pending = model.pods.filter((p) => !p.nodeName);
  const svc = model.services.map((s) => `Service ${s.name} → ${s.endpoints.length} ready pods`).join('. ');
  return [nodes, pending.length ? `Unscheduled: ${pending.map((p) => p.name).join(', ')}` : '', svc]
    .filter(Boolean)
    .join('. ');
}

export function ClusterDiagram({ state, showRequests = true, overlay, className }: ClusterDiagramProps) {
  const model = useMemo(() => layoutCluster(state), [state]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const reduce = useReducedMotion() ?? false;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = width ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, width / model.width)) : 1;
  const podsByUid = useMemo(() => new Map(model.pods.map((p) => [p.uid, p])), [model]);

  return (
    <div ref={wrapRef} className={[styles.wrap, className].filter(Boolean).join(' ')}>
      {overlay}
      <svg
        className={styles.svg}
        viewBox={`0 0 ${model.width} ${model.height}`}
        width={model.width * scale}
        height={model.height * scale}
        role="img"
        aria-label="Cluster diagram"
      >
        <title>{summary(model)}</title>
        {model.pending && (
          <g>
            <rect
              className={styles.pending}
              x={model.pending.x}
              y={model.pending.y}
              width={model.pending.w}
              height={model.pending.h}
              rx={10}
            />
            <text className={styles.laneLabel} x={model.pending.x + 12} y={model.pending.y + 16}>
              Waiting for a node
            </text>
          </g>
        )}
        {model.nodes.map((n) => (
          <g
            key={n.name}
            className={
              [n.ready ? '' : styles.nodeDown, n.powered ? '' : styles.nodeOff].filter(Boolean).join(' ') ||
              undefined
            }
          >
            <rect className={styles.node} x={n.x} y={n.y} width={n.w} height={n.h} rx={12} />
            <text className={styles.nodeName} x={n.x + 14} y={n.y + 22}>
              {n.name}
              {!n.powered && (
                <tspan className={styles.offLabel} dx={8}>
                  powered off
                </tspan>
              )}
            </text>
            <text className={styles.nodeMeta} x={n.x + 14} y={n.y + 36}>
              {n.role} · {n.podCount}/{n.capacity} pods
            </text>
            <g transform={`translate(${n.x + n.w - 14}, ${n.y + 14})`}>
              <rect
                className={n.ready ? styles.badgeOk : styles.badgeErr}
                x={-70}
                y={0}
                width={70}
                height={20}
                rx={10}
              />
              <text className={styles.badgeText} x={-35} y={14} textAnchor="middle">
                {n.ready ? 'Ready' : 'NotReady'}
              </text>
            </g>
          </g>
        ))}
        {model.groups.map((g) => (
          <g key={g.key}>
            <rect
              x={g.x}
              y={g.y}
              width={g.w}
              height={g.h}
              rx={8}
              fill={hueColor(g.hue, 0.05)}
              stroke={hueColor(g.hue, 0.55)}
              strokeDasharray="4 3"
            />
            <text className={styles.groupLabel} x={g.x + 8} y={g.y + 12} fill={hueColor(g.hue)}>
              {g.label}
            </text>
          </g>
        ))}
        {model.services.map((s) => (
          <g key={s.name}>
            {s.endpoints.map((uid) => {
              const p = podsByUid.get(uid);
              if (!p) return null;
              const x1 = s.x + s.w / 2;
              const y1 = s.y + s.h;
              const x2 = p.x + POD_W / 2;
              const y2 = p.y;
              const my = (y1 + y2) / 2;
              return (
                <path
                  key={uid}
                  className={styles.link}
                  d={`M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`}
                />
              );
            })}
            <rect className={styles.service} x={s.x} y={s.y} width={s.w} height={s.h} rx={10} />
            <text className={styles.serviceName} x={s.x + 12} y={s.y + 22}>
              svc/{s.name}
            </text>
            <text className={styles.serviceMeta} x={s.x + 12} y={s.y + 40}>
              {s.type} {s.clusterIP}:{s.ports}
            </text>
            {s.nodePorts && (
              <text className={styles.serviceMeta} x={s.x + 12} y={s.y + 56}>
                node port {s.nodePorts}
              </text>
            )}
          </g>
        ))}
        <AnimatePresence initial={false}>
          {model.pods.map((p) => (
            <PodChip key={p.uid} pod={p} reduce={reduce} />
          ))}
        </AnimatePresence>
        {showRequests && !reduce && <RequestDots model={model} pods={podsByUid} />}
      </svg>
      {model.owners.length > 0 && (
        <ul className={styles.legend} aria-label="Workloads">
          {model.owners.map((o) => (
            <li key={o.key}>
              <span className={styles.swatch} style={{ borderColor: hueColor(o.hue) }} aria-hidden="true" />
              <span className={styles.ownerKind}>{o.kind === 'Deployment' ? 'deploy' : 'rs'}/</span>
              {o.label}
              <span className={styles.ownerCount}>
                {o.ready}/{o.desired} ready
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PodChip({ pod, reduce }: { pod: PodView; reduce: boolean }) {
  const tone = TONE_VAR[pod.tone];
  const transition = reduce ? { duration: 0 } : { type: 'spring' as const, stiffness: 260, damping: 30 };
  return (
    <motion.g
      initial={{ x: pod.x, y: pod.y, opacity: 0, scale: 0.6 }}
      animate={{ x: pod.x, y: pod.y, opacity: pod.terminating ? 0.55 : 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.6, transition: { duration: reduce ? 0 : 0.35 } }}
      transition={transition}
      style={{ transformOrigin: `${POD_W / 2}px ${POD_H / 2}px`, transformBox: 'view-box' }}
    >
      <title>{`${pod.name}: ${pod.status}, ready ${pod.ready}, restarts ${pod.restarts}`}</title>
      <rect
        className={styles.pod}
        width={POD_W}
        height={POD_H}
        rx={7}
        strokeDasharray={pod.terminating ? '4 3' : undefined}
      />
      {pod.ownerKey && <rect x={0} y={0} width={4} height={POD_H} rx={2} fill={hueColor(pod.hue)} />}
      <circle cx={14} cy={14} r={4.5} fill={tone} />
      <text className={styles.podName} x={24} y={17}>
        {pod.label.length > 17 ? `${pod.label.slice(0, 16)}…` : pod.label}
      </text>
      <text className={styles.podStatus} x={11} y={32} fill={tone}>
        {pod.status.length > 20 ? `${pod.status.slice(0, 19)}…` : pod.status}
      </text>
      {pod.restarts > 0 && (
        <g transform={`translate(${POD_W - 6}, 6)`}>
          <circle r={9} className={styles.restartBadge} />
          <text className={styles.restartText} y={3.5} textAnchor="middle">
            {pod.restarts > 99 ? '99+' : pod.restarts}
          </text>
        </g>
      )}
    </motion.g>
  );
}
