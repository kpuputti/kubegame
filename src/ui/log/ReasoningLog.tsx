import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Component, SimEvent } from '../../sim/types';
import styles from './ReasoningLog.module.css';

/** Filter groups shown as chips; each maps to sim components. */
export const LOG_GROUPS: { id: string; label: string; components: Component[] }[] = [
  { id: 'api', label: 'API server', components: ['kubectl', 'api-server', 'etcd'] },
  { id: 'scheduler', label: 'Scheduler', components: ['scheduler'] },
  {
    id: 'controllers',
    label: 'Controllers',
    components: [
      'deployment-controller',
      'replicaset-controller',
      'endpoint-controller',
      'node-lifecycle-controller',
      'garbage-collector',
    ],
  },
  { id: 'kubelet', label: 'Kubelet', components: ['kubelet', 'kube-proxy'] },
  { id: 'docker', label: 'Docker', components: ['docker'] },
];

const SHOWN = 250;

const SHORT: Partial<Record<Component, string>> = {
  'deployment-controller': 'deployment',
  'replicaset-controller': 'replicaset',
  'endpoint-controller': 'endpoints',
  'node-lifecycle-controller': 'node-lifecycle',
  'garbage-collector': 'gc',
};

export function filterLog(log: SimEvent[], enabled: Set<string>): SimEvent[] {
  const allowed = new Set(LOG_GROUPS.filter((g) => enabled.has(g.id)).flatMap((g) => g.components));
  return log.filter((e) => allowed.has(e.component));
}

/** The controllers' reasoning, newest at the bottom, filterable by component. */
export function ReasoningLog({
  log,
  startTime = 0,
  groups = LOG_GROUPS.map((g) => g.id),
  title = 'What the cluster is thinking',
}: {
  log: SimEvent[];
  /** Sim time shown as t=0. */
  startTime?: number;
  /** Which filter chips to offer (e.g. no Docker in Kubernetes lessons). */
  groups?: string[];
  title?: string;
}) {
  const [enabled, setEnabled] = useState(() => new Set(groups));
  const listRef = useRef<HTMLOListElement>(null);
  const stick = useRef(true);
  const shown = useMemo(() => filterLog(log, enabled).slice(-SHOWN), [log, enabled]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [shown]);

  const toggle = (id: string) =>
    setEnabled((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <section className={styles.log} aria-label="Controller reasoning log">
      <div className={styles.header}>
        <h2 className={styles.title}>{title}</h2>
        <div className={styles.filters} role="group" aria-label="Filter by component">
          {LOG_GROUPS.filter((g) => groups.includes(g.id)).map((g) => (
            <button
              key={g.id}
              type="button"
              className={styles.chip}
              aria-pressed={enabled.has(g.id)}
              onClick={() => toggle(g.id)}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>
      <ol
        ref={listRef}
        className={styles.list}
        tabIndex={0}
        aria-label="Log entries"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {shown.length === 0 && <li className={styles.empty}>Nothing yet. Run a command or press play.</li>}
        {shown.map((e, i) => (
          <li
            key={`${e.tick}-${i}-${e.reason}`}
            className={e.type === 'Warning' ? styles.warning : undefined}
          >
            <span className={styles.time}>t={e.time - startTime}s</span>
            <span className={styles.component} data-component={e.component}>
              {SHORT[e.component] ?? e.component}
            </span>
            <span className={styles.message}>{e.message}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
