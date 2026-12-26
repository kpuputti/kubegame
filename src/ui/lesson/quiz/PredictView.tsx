import { useEffect, useRef, useState } from 'react';
import { RichText } from '../RichText';
import { faultLabel, parseDirective } from '../../../lessons/directives';
import { predictCommands } from '../../../lessons/scenario';
import { formatDuration } from '../../../lessons/transcript';
import type { PredictQuestion } from '../../../lessons/types';
import { ClusterDiagram } from '../../diagram/ClusterDiagram';
import { runInSession } from '../../sim/script';
import { SimSession } from '../../sim/session';
import { useSessionSnapshot } from '../../sim/useSession';
import { OptionList } from './OptionList';
import styles from './Quiz.module.css';

const FRAME_MS = 120;
/** Long scenarios play several sim seconds per frame, so no play-out takes more than about 6 seconds. */
const MAX_FRAMES = 50;

/** Predict the outcome: answer first, then watch the sim play the scenario out. */
export function PredictView({
  question,
  order,
  answered,
  onAnswer,
}: {
  question: PredictQuestion;
  order: readonly string[];
  answered?: string | undefined;
  onAnswer: (optionId: string, correct: boolean) => void;
}) {
  const [session] = useState(() => new SimSession(question.setup()));
  const [commands] = useState(() => predictCommands(question, session.state));
  const [phase, setPhase] = useState<'before' | 'playing' | 'after'>(answered ? 'after' : 'before');
  const { state } = useSessionSnapshot(session);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const outcome =
    phase === 'after' ? question.options.find((o) => o.id === question.outcome(state)) : undefined;

  useEffect(() => {
    // Coming back to an answered question: show the final state straight away.
    if (answered && session.history.length === 0) {
      for (const c of commands) runInSession(session, c);
      for (let i = 0; i < question.seconds; i++) session.step();
    }
  }, [answered, commands, question.seconds, session]);

  // Stop the play-out only on unmount. (Clearing it whenever `answered` changed froze it mid-play.)
  useEffect(() => () => clearInterval(timer.current), []);

  const answer = (id: string) => {
    onAnswer(id, question.options.find((o) => o.id === id)?.correct === true);
    for (const c of commands) runInSession(session, c);
    setPhase('playing');
    let left = question.seconds;
    const perFrame = Math.max(1, Math.ceil(question.seconds / MAX_FRAMES));
    timer.current = setInterval(() => {
      for (let i = 0; i < perFrame && left > 0; i++, left--) session.step();
      if (left <= 0) {
        clearInterval(timer.current);
        setPhase('after');
      }
    }, FRAME_MS);
  };

  return (
    <div className={styles.predict}>
      <div className={styles.scenario}>
        <ClusterDiagram state={state} className={styles.miniDiagram} />
        <div className={styles.scenarioCommands}>
          <span className={styles.scenarioLabel}>
            Then this runs, and {formatDuration(question.seconds)} pass:
          </span>
          {commands.map((c) => {
            const d = parseDirective(c);
            return (
              <code key={c}>
                {d?.kind === 'node-down' || d?.kind === 'node-up' ? `⚡ ${faultLabel(d)}` : `$ ${c}`}
              </code>
            );
          })}
        </div>
      </div>
      <OptionList
        options={question.options}
        order={order}
        answered={answered}
        onAnswer={answer}
        submitLabel="Lock in and play it out"
      />
      <p className={styles.playStatus} role="status">
        {phase === 'playing' && 'Playing it out…'}
        {phase === 'after' && outcome && (
          <>
            The simulation ended with:{' '}
            <strong>
              <RichText text={outcome.text} />
            </strong>
          </>
        )}
      </p>
    </div>
  );
}
