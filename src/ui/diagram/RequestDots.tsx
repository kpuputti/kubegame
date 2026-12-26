import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { pickEndpoint } from '../../sim/routing';
import { POD_W, type DiagramModel, type PodView } from './layout';

interface Dot {
  id: number;
  xs: number[];
  ys: number[];
}

/** One request per Service every this many ms (real traffic is visual only; the sim isn't involved). */
const SPAWN_MS = 900;
const TRAVEL_S = 1.1;
const MAX_DOTS = 60;
const SAMPLES = 10;

/** Points along the same cubic curve the Service → pod link uses. */
function curve(x1: number, y1: number, x2: number, y2: number): { xs: number[]; ys: number[] } {
  const my = (y1 + y2) / 2;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const u = 1 - t;
    xs.push(u * u * u * x1 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x2);
    ys.push(u * u * u * y1 + 3 * u * u * t * my + 3 * u * t * t * my + t * t * t * y2);
  }
  return { xs, ys };
}

export function RequestDots({ model, pods }: { model: DiagramModel; pods: Map<string, PodView> }) {
  const [dots, setDots] = useState<Dot[]>([]);
  const latest = useRef({ model, pods });
  const seq = useRef(0);

  useEffect(() => {
    latest.current = { model, pods };
  }, [model, pods]);

  useEffect(() => {
    const timer = setInterval(() => {
      const { model: m, pods: byUid } = latest.current;
      const fresh: Dot[] = [];
      for (const s of m.services) {
        // Like kube-proxy: each new connection goes to a random ready endpoint.
        const targets = s.endpoints.map((uid) => byUid.get(uid)).filter((p): p is PodView => Boolean(p));
        const pod = pickEndpoint(targets, Math.random());
        if (!pod) continue;
        fresh.push({ id: seq.current++, ...curve(s.x + s.w / 2, s.y + s.h, pod.x + POD_W / 2, pod.y) });
      }
      if (fresh.length) setDots((d) => [...d, ...fresh].slice(-MAX_DOTS));
    }, SPAWN_MS);
    return () => clearInterval(timer);
  }, []);

  return (
    <g aria-hidden="true">
      {dots.map((d) => (
        <motion.circle
          key={d.id}
          r={4}
          cx={0}
          cy={0}
          fill="var(--accent-strong)"
          initial={{ x: d.xs[0], y: d.ys[0], opacity: 0 }}
          animate={{ x: d.xs, y: d.ys, opacity: [0, 1, 1, 1, 0] }}
          transition={{ duration: TRAVEL_S, ease: 'easeInOut' }}
          onAnimationComplete={() => setDots((all) => all.filter((x) => x.id !== d.id))}
        />
      ))}
    </g>
  );
}
