import { humanDuration } from '../../../sim/time';
import type { KubeObject, SimState } from '../../../sim/types';

/** Columns `kubectl get` prints for one kind. */
export interface TablePrinter<T extends KubeObject = KubeObject> {
  headers: string[];
  /** Extra columns for -o wide, appended after `headers`. */
  wideHeaders: string[];
  /** Cells for `headers` (the NAME cell included). */
  row: (obj: T, state: SimState) => string[];
  wideRow: (obj: T, state: SimState) => string[];
}

/** AGE / LAST SEEN cells. */
export function age(state: SimState, t: number | undefined): string {
  return t === undefined ? '<unknown>' : humanDuration(state.time - t);
}
