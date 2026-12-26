// Line-numbered problems in manifest text, for the YAML editor: syntax
// errors, unknown kinds and fields, wrong types, and validation errors, all
// checked by the same code the API server path uses.

import { KINDS, KNOWN_UNSUPPORTED_RESOURCES } from '../kinds/registry';
import { checkSchema } from '../kinds/schema';
import { formatFieldError } from '../kinds/validation';
import type { KubeObject } from '../types';
import { objectFromManifest } from './manifest';
import { lineOfPath, parseYamlDocs, type ParsedDoc } from './yaml';

export interface Diagnostic {
  /** 1-based line. */
  line: number;
  col?: number;
  severity: 'error' | 'warning';
  message: string;
}

/** "spec.containers[0].image" → ["spec", "containers", 0, "image"]. */
export function splitPath(path: string): (string | number)[] {
  const out: (string | number)[] = [];
  for (const part of path.split('.')) {
    const m = part.match(/^([^[]*)((?:\[\d+\])*)$/);
    if (!m) {
      out.push(part);
      continue;
    }
    if (m[1]) out.push(m[1]);
    for (const idx of m[2]!.matchAll(/\[(\d+)\]/g)) out.push(Number(idx[1]));
  }
  return out;
}

function docDiagnostics(text: string, d: ParsedDoc): Diagnostic[] {
  const out: Diagnostic[] = [];
  const at = (path: string) => lineOfPath(text, d, splitPath(path)) ?? d.startLine;
  const v = d.value;
  if (v === null) return out;
  if (typeof v !== 'object' || Array.isArray(v)) {
    return [
      {
        line: d.startLine,
        severity: 'error',
        message: 'A manifest must be a mapping with apiVersion, kind, metadata and spec.',
      },
    ];
  }
  const m = v as Record<string, unknown>;
  if (typeof m.apiVersion !== 'string')
    out.push({ line: d.startLine, severity: 'error', message: 'apiVersion not set' });
  if (typeof m.kind !== 'string') out.push({ line: d.startLine, severity: 'error', message: 'kind not set' });
  if (out.length) return out;
  const kind = m.kind as string;
  const info = KINDS.find((k) => k.kind === kind);
  if (!info) {
    const supported = Object.values(KNOWN_UNSUPPORTED_RESOURCES).includes(kind);
    out.push({
      line: at('kind'),
      severity: 'error',
      message: supported
        ? `kind "${kind}" is not supported in this simulator yet`
        : `no matches for kind "${kind}" in version "${String(m.apiVersion)}"`,
    });
    return out;
  }
  if (info.apiVersion !== m.apiVersion) {
    out.push({
      line: at('apiVersion'),
      severity: 'error',
      message: `no matches for kind "${kind}" in version "${String(m.apiVersion)}" (${kind} is ${info.apiVersion})`,
    });
    return out;
  }
  const issues = checkSchema(m, kind);
  for (const i of issues) {
    if (i.kind === 'unknown')
      out.push({ line: at(i.path), severity: 'error', message: `unknown field "${i.path}"` });
    else if (i.kind === 'type')
      out.push({ line: at(i.path), severity: 'error', message: `wrong type: ${i.detail ?? i.path}` });
    else
      out.push({
        line: at(i.path),
        severity: 'warning',
        message: `"${i.path}" is a real field, but this simulator ignores it`,
      });
  }
  if (out.some((x) => x.severity === 'error')) return out;
  const meta = (m.metadata ?? {}) as Record<string, unknown>;
  const obj: KubeObject = objectFromManifest(
    info,
    m,
    typeof meta.namespace === 'string' ? meta.namespace : 'default',
  );
  for (const e of info.validate?.(obj) ?? []) {
    out.push({ line: at(e.field), severity: 'error', message: formatFieldError(e) });
  }
  return out;
}

export function diagnoseManifest(text: string): Diagnostic[] {
  const parsed = parseYamlDocs(text);
  if (!parsed.ok) {
    return [
      {
        line: parsed.problem.line,
        col: parsed.problem.col,
        severity: 'error',
        message: parsed.problem.message,
      },
    ];
  }
  if (!parsed.docs.some((d) => d.value !== null)) return [];
  return parsed.docs.flatMap((d) => docDiagnostics(text, d)).sort((a, b) => a.line - b.line);
}
