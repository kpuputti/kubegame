import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef } from 'react';
import type { PuzzleDef } from '../../../lessons/types';
import { Line } from '../mdx/Story';
import styles from './Puzzle.module.css';

const BURST = Array.from({ length: 18 }, (_, i) => {
  const angle = (i / 18) * Math.PI * 2;
  return {
    x: Math.cos(angle) * (90 + (i % 3) * 30),
    y: Math.sin(angle) * (60 + (i % 4) * 22),
    hue: (i * 47) % 360,
  };
});

/** Shown when the puzzle is solved. */
export function Celebration({
  win = [],
  onContinue,
  onStay,
}: {
  win?: PuzzleDef['win'];
  onContinue: () => void;
  onStay: () => void;
}) {
  const reduce = useReducedMotion() ?? false;
  const continueRef = useRef<HTMLButtonElement>(null);
  useEffect(() => continueRef.current?.focus(), []);
  return (
    <div className={styles.celebrateBackdrop}>
      <motion.div
        className={styles.celebrate}
        role="dialog"
        aria-modal="true"
        aria-labelledby="puzzle-solved-title"
        initial={reduce ? false : { scale: 0.85, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 20 }}
        onKeyDown={(e) => e.key === 'Escape' && onStay()}
      >
        {!reduce && (
          <div className={styles.burst} aria-hidden="true">
            {BURST.map((b, i) => (
              <motion.span
                key={i}
                className={styles.spark}
                style={{ background: `hsl(${b.hue} 80% 65%)` }}
                initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                animate={{ x: b.x, y: b.y, opacity: 0, scale: 0.4 }}
                transition={{ duration: 1.1, ease: 'easeOut', delay: 0.05 }}
              />
            ))}
          </div>
        )}
        <h2 id="puzzle-solved-title">Puzzle solved</h2>
        <p>Every goal is met. Nicely done.</p>
        {win.length > 0 && (
          <div className={styles.win}>
            {win.map((l, i) => (
              <Line key={i} who={l.who}>
                {l.text}
              </Line>
            ))}
          </div>
        )}
        <div className={styles.celebrateActions}>
          <button ref={continueRef} type="button" className={styles.primary} onClick={onContinue}>
            Take the quiz
          </button>
          <button type="button" className={styles.secondary} onClick={onStay}>
            Keep exploring
          </button>
        </div>
      </motion.div>
    </div>
  );
}
