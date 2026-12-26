// Script directives shared by transcripts, puzzle solutions, quiz play-outs
// and live views. A line that starts with `@` is not typed into the
// terminal: it changes the world around it (time passes, a file changes, a
// node loses power).

import { killNode, restoreNode } from '../sim/faults';
import type { SimState } from '../sim/types';

export type Directive =
  | { kind: 'wait'; seconds: number }
  | { kind: 'edit'; file: string; from: string; to: string }
  | { kind: 'write'; path: string }
  | { kind: 'node-down'; node: string }
  | { kind: 'node-up'; node: string };

/** Parse `@wait 30`, `@edit f a -> b`, `@write f`, `@node-down node-2`, `@node-up node-2`. Undefined for commands. */
export function parseDirective(line: string): Directive | undefined {
  const l = line.trim();
  if (!l.startsWith('@')) return undefined;
  let m = /^@wait\s+(\d+)$/.exec(l);
  if (m) return { kind: 'wait', seconds: Number(m[1]) };
  m = /^@edit\s+(\S+)\s+(.+?)\s+->\s+(.+)$/.exec(l);
  if (m) return { kind: 'edit', file: m[1]!, from: m[2]!, to: m[3]! };
  m = /^@write\s+(\S+)$/.exec(l);
  if (m) return { kind: 'write', path: m[1]! };
  m = /^@node-(down|up)\s+(\S+)$/.exec(l);
  if (m) return { kind: m[1] === 'down' ? 'node-down' : 'node-up', node: m[2]! };
  throw new Error(`Unknown directive: ${l}`);
}

/** Apply a node fault directive. Throws if the node doesn't exist or is already in that state. */
export function applyNodeFault(
  state: SimState,
  d: { kind: 'node-down' | 'node-up'; node: string },
): SimState {
  const draft = structuredClone(state);
  const ok = d.kind === 'node-down' ? killNode(draft, d.node) : restoreNode(draft, d.node);
  if (!ok)
    throw new Error(
      `@${d.kind} ${d.node}: no such node, or it is already ${d.kind === 'node-down' ? 'down' : 'up'}`,
    );
  return draft;
}

/** What a node fault looks like in a transcript or log: "node-2 loses power". */
export function faultLabel(d: { kind: 'node-down' | 'node-up'; node: string }): string {
  return d.kind === 'node-down' ? `${d.node} loses power` : `${d.node} is back on`;
}
