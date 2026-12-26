import { useEffect, useState, useSyncExternalStore } from 'react';
import type { SimState } from '../../sim/types';
import { SimSession, type SessionOptions, type SessionSnapshot } from './session';

/** Subscribe a component to a session's snapshot. */
export function useSessionSnapshot(session: SimSession): SessionSnapshot {
  return useSyncExternalStore(session.subscribe, session.getSnapshot);
}

/** Create a session for the lifetime of a component; its clock stops on unmount. */
export function useNewSession(initial: () => SimState, options?: SessionOptions): SimSession {
  const [session] = useState(() => new SimSession(initial(), options));
  useEffect(() => () => session.dispose(), [session]);
  return session;
}
