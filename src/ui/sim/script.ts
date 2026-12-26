// Running a script line in a live session: commands go to the terminal,
// `@wait` steps the clock and `@node-down` / `@node-up` inject node faults.

import { parseDirective } from '../../lessons/directives';
import { killNode, restoreNode } from '../../sim/faults';
import type { SimSession } from './session';

export function runInSession(session: SimSession, line: string): void {
  const d = parseDirective(line);
  if (!d) {
    session.run(line);
    return;
  }
  switch (d.kind) {
    case 'wait':
      for (let i = 0; i < d.seconds; i++) session.step();
      return;
    case 'node-down':
      session.mutate((draft) => void killNode(draft, d.node));
      return;
    case 'node-up':
      session.mutate((draft) => void restoreNode(draft, d.node));
      return;
    default:
      throw new Error(`${line}: not supported in a live view`);
  }
}
