// Label selectors: matching and parsing of the `-l` string syntax.

import type { LabelSelector, LabelSelectorRequirement, Labels } from './types';

export function matchesSelector(labels: Labels | undefined, selector: LabelSelector | undefined): boolean {
  // An empty or missing selector matches nothing for controllers; callers
  // that want "match everything" pass `{}` explicitly via matchesLabelQuery.
  if (!selector) return false;
  const l = labels ?? {};
  for (const [k, v] of Object.entries(selector.matchLabels ?? {})) {
    if (l[k] !== v) return false;
  }
  for (const req of selector.matchExpressions ?? []) {
    if (!matchesRequirement(l, req)) return false;
  }
  return true;
}

/** Service selectors are plain maps; an empty map selects nothing. */
export function matchesMap(labels: Labels | undefined, selector: Labels | undefined): boolean {
  if (!selector || Object.keys(selector).length === 0) return false;
  const l = labels ?? {};
  return Object.entries(selector).every(([k, v]) => l[k] === v);
}

function matchesRequirement(labels: Labels, req: LabelSelectorRequirement): boolean {
  const has = Object.prototype.hasOwnProperty.call(labels, req.key);
  const value = labels[req.key];
  switch (req.operator) {
    case 'In':
      return has && (req.values ?? []).includes(value!);
    case 'NotIn':
      return !has || !(req.values ?? []).includes(value!);
    case 'Exists':
      return has;
    case 'DoesNotExist':
      return !has;
  }
}

export type QueryRequirement =
  | { key: string; op: '=' | '!='; value: string }
  | { key: string; op: 'in' | 'notin'; values: string[] }
  | { key: string; op: 'exists' | '!exists' };

/**
 * Parse kubectl's `-l` syntax: `app=web,tier!=db`, `env in (a,b)`,
 * `env notin (a)`, `app`, `!app`, `app==web`.
 */
export function parseLabelQuery(query: string): QueryRequirement[] | { error: string } {
  const reqs: QueryRequirement[] = [];
  const parts = splitTopLevel(query.trim());
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) return { error: `unable to parse requirement: found '', expected: identifier` };
    let m: RegExpMatchArray | null;
    if ((m = part.match(/^([\w./-]+)\s+(in|notin)\s+([^(\s]\S*)/))) {
      return { error: `unable to parse requirement: found '${m[3]}' expected: '('` };
    }
    if ((m = part.match(/^([\w./-]+)\s+(in|notin)\s+\(([^)]*)\)$/))) {
      const values = m[3]!
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
      reqs.push({ key: m[1]!, op: m[2] as 'in' | 'notin', values });
    } else if ((m = part.match(/^([\w./-]+)\s*!=\s*([\w./-]*)$/))) {
      reqs.push({ key: m[1]!, op: '!=', value: m[2]! });
    } else if ((m = part.match(/^([\w./-]+)\s*==?\s*([\w./-]*)$/))) {
      reqs.push({ key: m[1]!, op: '=', value: m[2]! });
    } else if ((m = part.match(/^!([\w./-]+)$/))) {
      reqs.push({ key: m[1]!, op: '!exists' });
    } else if ((m = part.match(/^([\w./-]+)$/))) {
      reqs.push({ key: m[1]!, op: 'exists' });
    } else {
      return { error: `unable to parse requirement: ${part}` };
    }
  }
  return reqs;
}

function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

export function matchesLabelQuery(labels: Labels | undefined, reqs: QueryRequirement[]): boolean {
  const l = labels ?? {};
  return reqs.every((r) => {
    const has = Object.prototype.hasOwnProperty.call(l, r.key);
    switch (r.op) {
      case '=':
        return has && l[r.key] === r.value;
      case '!=':
        return !has || l[r.key] !== r.value;
      case 'in':
        return has && r.values.includes(l[r.key]!);
      case 'notin':
        return !has || !r.values.includes(l[r.key]!);
      case 'exists':
        return has;
      case '!exists':
        return !has;
    }
  });
}

/** Format a LabelSelector the way kubectl describe prints it: `app=web,tier in (a,b)`. */
export function formatSelector(selector: LabelSelector | undefined): string {
  if (!selector) return '<none>';
  const parts: string[] = [];
  for (const [k, v] of Object.entries(selector.matchLabels ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    parts.push(`${k}=${v}`);
  }
  for (const r of selector.matchExpressions ?? []) {
    if (r.operator === 'Exists') parts.push(r.key);
    else if (r.operator === 'DoesNotExist') parts.push(`!${r.key}`);
    else parts.push(`${r.key} ${r.operator.toLowerCase()} (${(r.values ?? []).join(',')})`);
  }
  return parts.length ? parts.join(',') : '<none>';
}

export function formatLabels(labels: Labels | undefined, emptyText = '<none>'): string {
  const entries = Object.entries(labels ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return entries.length ? entries.map(([k, v]) => `${k}=${v}`).join(',') : emptyText;
}
