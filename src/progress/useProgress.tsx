import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { Progress } from './schema';
import type { KeyValueStorage, ProgressStore } from './store';

const ProgressContext = createContext<ProgressStore | null>(null);

/** localStorage, or undefined where the browser blocks it. */
export function browserStorage(): KeyValueStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function ProgressProvider({ store, children }: { store: ProgressStore; children: ReactNode }) {
  return <ProgressContext.Provider value={store}>{children}</ProgressContext.Provider>;
}

export function useProgressStore(): ProgressStore {
  const store = useContext(ProgressContext);
  if (!store) throw new Error('useProgressStore needs a <ProgressProvider>');
  return store;
}

export function useProgress(): Progress {
  const store = useProgressStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
