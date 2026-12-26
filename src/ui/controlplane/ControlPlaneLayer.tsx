import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import type { ApiFlow } from '../sim/session';
import { buildFlowStory, type Component, type FlowStory } from './flow';
import styles from './ControlPlaneLayer.module.css';

const BOX_W = 150;
const BOX_H = 46;
const VIEW_W = 760;
const VIEW_H = 196;

const BOXES: Record<Component, { x: number; y: number; label: string; sub: string }> = {
  kubectl: { x: 10, y: 14, label: 'kubectl', sub: 'your terminal' },
  node: { x: 10, y: 136, label: 'Worker node', sub: 'kubelet · kube-proxy' },
  apiserver: { x: 300, y: 14, label: 'API server', sub: 'kube-apiserver' },
  etcd: { x: 590, y: 14, label: 'etcd', sub: 'cluster store' },
  controllers: { x: 250, y: 136, label: 'Controllers', sub: 'kube-controller-manager' },
  scheduler: { x: 470, y: 136, label: 'Scheduler', sub: 'kube-scheduler' },
};

const center = (c: Component) => ({ x: BOXES[c].x + BOX_W / 2, y: BOXES[c].y + BOX_H / 2 });

/** How long a step stays up while playing: long enough to read its caption (about 4 words a second), at least 4 s. */
export function stepMs(caption: string): number {
  const words = caption.split(/\s+/).filter(Boolean).length;
  return Math.max(4000, Math.round(words * 250) + 1500);
}

export interface ControlPlaneLayerProps {
  flow?: ApiFlow | undefined;
}

/** The control plane panel: shows how the last command travelled through the cluster's components. */
export function ControlPlaneLayer({ flow }: ControlPlaneLayerProps) {
  const story = useMemo(() => (flow ? buildFlowStory(flow.calls) : undefined), [flow]);
  return (
    <section className={styles.layer} aria-label="Control plane">
      {story && flow ? (
        <FlowPlayer key={flow.id} story={story} command={flow.command} />
      ) : (
        <>
          <Components />
          <p className={styles.caption}>
            Run a kubectl command to see how it travels through the control plane.
          </p>
        </>
      )}
    </section>
  );
}

function Components({
  active = [] as Component[],
  children,
}: {
  active?: Component[];
  children?: React.ReactNode;
}) {
  const api = center('apiserver');
  return (
    <svg className={styles.svg} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} aria-hidden="true">
      {(Object.keys(BOXES) as Component[])
        .filter((c) => c !== 'apiserver')
        .map((c) => {
          const p = center(c);
          return <line key={c} className={styles.wire} x1={api.x} y1={api.y} x2={p.x} y2={p.y} />;
        })}
      <rect className={styles.controlPlane} x={180} y={4} width={VIEW_W - 188} height={VIEW_H - 8} rx={10} />
      <text className={styles.areaLabel} x={VIEW_W - 16} y={VIEW_H - 12} textAnchor="end">
        control plane
      </text>
      {children}
      {(Object.keys(BOXES) as Component[]).map((c) => {
        const b = BOXES[c];
        return (
          <g key={c} className={active.includes(c) ? styles.active : undefined}>
            <rect className={styles.box} x={b.x} y={b.y} width={BOX_W} height={BOX_H} rx={7} />
            <text className={styles.boxLabel} x={b.x + BOX_W / 2} y={b.y + 20} textAnchor="middle">
              {b.label}
            </text>
            <text className={styles.boxSub} x={b.x + BOX_W / 2} y={b.y + 36} textAnchor="middle">
              {b.sub}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function FlowPlayer({ story, command }: { story: FlowStory; command: string }) {
  const [index, setIndex] = useState(0);
  // Starts paused on step 1: the learner steps through, or presses "Play steps".
  const [playing, setPlaying] = useState(false);
  const [run, setRun] = useState(0);
  const reduce = useReducedMotion() ?? false;
  const last = story.steps.length - 1;
  const current = story.steps[index]!;

  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => {
      if (index >= last) setPlaying(false);
      else setIndex(index + 1);
    }, stepMs(current.caption));
    return () => clearTimeout(t);
  }, [playing, index, last, current.caption]);

  const from = center(current.from);
  const to = center(current.to);
  const moving = current.from !== current.to;

  return (
    <>
      <div className={styles.head}>
        <code className={styles.command}>$ {command}</code>
        <span className={styles.title}>
          {story.title}
          {story.extraCalls > 0 && (
            <span className={styles.extra}>
              {' '}
              (+{story.extraCalls} more request{story.extraCalls === 1 ? '' : 's'})
            </span>
          )}
        </span>
      </div>
      <Components active={[current.from, current.to]}>
        {moving ? (
          <motion.circle
            key={`${run}-${index}`}
            className={styles.packet}
            r={7}
            initial={{ cx: from.x, cy: from.y, opacity: 0 }}
            animate={{ cx: to.x, cy: to.y, opacity: [0, 1, 1, 0.9] }}
            transition={{ duration: reduce ? 0 : 1.1, ease: 'easeInOut' }}
          />
        ) : (
          <motion.circle
            key={`${run}-${index}`}
            className={styles.pulse}
            cx={from.x}
            cy={from.y}
            initial={{ r: 20, opacity: 0.7 }}
            animate={reduce ? { r: 20, opacity: 0.5 } : { r: 70, opacity: 0 }}
            transition={{ duration: 1.2, repeat: reduce ? 0 : 1 }}
          />
        )}
      </Components>
      <p className={styles.caption} aria-live="polite">
        <span className={styles.stepNo}>
          Step {index + 1} of {story.steps.length}
        </span>{' '}
        {current.caption}
      </p>
      <div className={styles.controls}>
        <button
          type="button"
          onClick={() => (setPlaying(false), setIndex(Math.max(0, index - 1)))}
          disabled={index === 0}
        >
          ← Previous step
        </button>
        <button
          type="button"
          onClick={() => (setPlaying(false), setIndex(Math.min(last, index + 1)))}
          disabled={index === last}
        >
          Next step →
        </button>
        <button
          type="button"
          onClick={() => {
            setIndex(0);
            setRun(run + 1);
            setPlaying(true);
          }}
        >
          Replay
        </button>
        <button
          type="button"
          aria-pressed={playing}
          onClick={() => setPlaying(!playing)}
          disabled={!playing && index === last}
        >
          {playing ? 'Pause steps' : 'Play steps'}
        </button>
      </div>
    </>
  );
}
