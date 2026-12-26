// kubectl describe's PrefixWriter: each line is indented by level (two
// spaces per level) and cells are separated by tabs; the whole output then
// goes through the tabwriter.

import { eventsFor } from '../../../sim/events';
import { formatLabels } from '../../../sim/selectors';
import { humanDuration, toRfc3339 } from '../../../sim/time';
import type { KubeEvent, KubeObject, Labels, SimState, Toleration } from '../../../sim/types';
import { DESCRIBE, tabwrite } from '../../tabwriter';

export class DescribeWriter {
  private lines: string[] = [];

  line(level: number, ...cells: string[]): this {
    this.lines.push('  '.repeat(level) + cells.join('\t'));
    return this;
  }

  /** Multi-line value: first line after the label, the rest under it (Labels, Annotations, Tolerations). */
  list(level: number, label: string, values: string[], empty = '<none>'): this {
    if (!values.length) return this.line(level, label, empty);
    this.line(level, label, values[0]!);
    // Continuation lines start with an empty cell, so the tabwriter lines them up under the first value.
    for (const v of values.slice(1)) this.line(0, '', v);
    return this;
  }

  blank(): this {
    this.lines.push('');
    return this;
  }

  render(): string {
    return tabwrite(this.lines.join('\n'), DESCRIBE);
  }

  /** Lines with raw tabs (kubectl rollout history --revision prints without a tabwriter). */
  renderRaw(): string {
    return this.lines.join('\n');
  }
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** RFC 1123 with numeric zone, as describe prints times. The sim prints UTC. */
export function describeTime(simSeconds: number): string {
  const d = new Date(toRfc3339(simSeconds));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${DAYS[d.getUTCDay()]}, ${p(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} +0000`;
}

export function labelLines(labels: Labels | undefined): string[] {
  const s = formatLabels(labels, '');
  return s ? s.split(',') : [];
}

/** Annotations as "key: value", skipping the last-applied blob like kubectl does. */
export function annotationLines(annotations: Record<string, string> | undefined): string[] {
  return Object.entries(annotations ?? {})
    .filter(([k]) => k !== 'kubectl.kubernetes.io/last-applied-configuration')
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}: ${v}`);
}

export function tolerationLines(tolerations: Toleration[] | undefined): string[] {
  return (tolerations ?? []).map((t) => {
    let s = t.key ?? '';
    if (t.value) s += `=${t.value}`;
    if (t.effect) s += `:${t.effect}`;
    if (t.operator === 'Exists' && !t.value) s += ' op=Exists';
    if (t.tolerationSeconds !== undefined) s += ` for ${t.tolerationSeconds}s`;
    return s;
  });
}

/** The Events section shared by every describer. */
export function writeEvents(w: DescribeWriter, state: SimState, obj: KubeObject): void {
  const events = eventsFor(state, { kind: obj.kind, name: obj.metadata.name, uid: obj.metadata.uid }).sort(
    (a, b) => a.lastTimestamp - b.lastTimestamp || a.firstTimestamp - b.firstTimestamp,
  );
  if (!events.length) {
    w.line(0, 'Events:', '<none>');
    return;
  }
  w.line(0, 'Events:');
  w.line(1, 'Type', 'Reason', 'Age', 'From', 'Message');
  w.line(1, '----', '------', '----', '----', '-------');
  for (const e of events)
    w.line(1, e.type, e.reason, eventAgeText(state, e), e.source.component, eventMessage(e));
}

function eventAgeText(state: SimState, e: KubeEvent): string {
  const last = humanDuration(state.time - e.lastTimestamp);
  return e.count > 1 ? `${last} (x${e.count} over ${humanDuration(state.time - e.firstTimestamp)})` : last;
}

function eventMessage(e: KubeEvent): string {
  const msg = e.message.trim();
  return e.involvedObject.fieldPath ? `${e.involvedObject.fieldPath}: ${msg}` : msg;
}
