import { useEffect, useRef, useState } from 'react';
import { predictCommands } from '../../../lessons/scenario';
import type { PredictQuestion } from '../../../lessons/types';
import { ClusterDiagram } from '../../diagram/ClusterDiagram';
import { SimSession } from '../../sim/session';
import { useSessionSnapshot } from '../../sim/useSession';
import { OptionList } from './OptionList';
import styles from './Quiz.module.css';

const PLAY_MS_PER_SECOND = 120;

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
      for (const c of commands) session.run(c);
      for (let i = 0; i < question.seconds; i++) session.step();
    }
  }, [answered, commands, question.seconds, session]);

  // Stop the play-out only on unmount. (Clearing it whenever `answered` changed froze it mid-play.)
  useEffect(() => () => clearInterval(timer.current), []);

  const answer = (id: string) => {
    onAnswer(id, question.options.find((o) => o.id === id)?.correct === true);
    for (const c of commands) session.run(c);
    setPhase('playing');
    let left = question.seconds;
    timer.current = setInterval(() => {
      session.step();
      left--;
      if (left <= 0) {
        clearInterval(timer.current);
        setPhase('after');
      }
    }, PLAY_MS_PER_SECOND);
  };

  return (
    <div className={styles.predict}>
      <div className={styles.scenario}>
        <ClusterDiagram state={state} className={styles.miniDiagram} />
        <div className={styles.scenarioCommands}>
          <span className={styles.scenarioLabel}>Then this runs, and {question.seconds}s pass:</span>
          {commands.map((c) => (
            <code key={c}>$ {c}</code>
          ))}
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
            The simulation ended with: <strong>{outcome.text}</strong>
          </>
        )}
      </p>
    </div>
  );
}
