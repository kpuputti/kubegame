// Parsing manifest text (one or more YAML documents). Errors carry a
// position for the editor and go-yaml style wording for kubectl, which
// prints "error converting YAML to JSON: yaml: line N: <reason>".

import YAML, { type Document } from 'yaml';

export interface YamlProblem {
  /** 1-based line and column for the editor. */
  line: number;
  col: number;
  /** Friendly message for the editor (from the parser). */
  message: string;
  /** What kubectl prints after "error parsing <file>: ". */
  kubectl: string;
}

export interface ParsedDoc {
  /** Plain JSON value of the document (null for an empty document). */
  value: unknown;
  doc: Document.Parsed;
  /** 1-based line where the document starts. */
  startLine: number;
}

export type ParseResult = { ok: true; docs: ParsedDoc[] } | { ok: false; problem: YamlProblem };

const GO_YAML_REASON: Record<string, string> = {
  BLOCK_AS_IMPLICIT_KEY: 'mapping values are not allowed in this context',
  MULTILINE_IMPLICIT_KEY: 'mapping values are not allowed in this context',
  TAB_AS_INDENT: 'found character that cannot start any token',
  MISSING_CHAR: 'found unexpected end of stream',
  BAD_INDENT: 'did not find expected key',
  UNEXPECTED_TOKEN: 'did not find expected key',
};

function lineOf(text: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) if (text[i] === '\n') line++;
  return line;
}

export function parseYamlDocs(text: string): ParseResult {
  const lines = text.split('\n');
  const docs = YAML.parseAllDocuments(text, { version: '1.1', uniqueKeys: true, prettyErrors: true });
  const list = Array.isArray(docs) ? docs : [docs];
  const out: ParsedDoc[] = [];
  for (const doc of list) {
    const err = doc.errors[0];
    if (err) {
      const line = err.linePos?.[0].line ?? 1;
      const col = err.linePos?.[0].col ?? 1;
      const friendly = err.message.split('\n')[0]!.replace(/ at line \d+, column \d+:?$/, '');
      if (err.code === 'DUPLICATE_KEY') {
        const key = (lines[line - 1] ?? '').slice(col - 1).match(/^([^:\s]+)/)?.[1] ?? '';
        return {
          ok: false,
          problem: {
            line,
            col,
            message: friendly,
            kubectl: `error converting YAML to JSON: yaml: unmarshal errors:\n  line ${line}: key "${key}" already set in map`,
          },
        };
      }
      let goLine = line;
      if (err.code === 'BLOCK_AS_IMPLICIT_KEY' || err.code === 'MULTILINE_IMPLICIT_KEY') {
        // go-yaml reports the line holding the offending ':'.
        if ((lines[line] ?? '').includes(':') && !(lines[line - 1] ?? '').slice(col - 1).includes(':'))
          goLine = line + 1;
      }
      const reason = GO_YAML_REASON[err.code] ?? 'did not find expected key';
      return {
        ok: false,
        problem: {
          line,
          col,
          message: friendly,
          kubectl: `error converting YAML to JSON: yaml: line ${goLine}: ${reason}`,
        },
      };
    }
    const value: unknown = doc.toJS({ maxAliasCount: 50 });
    const start = (doc.contents as { range?: [number, number, number] } | null)?.range?.[0] ?? doc.range[0];
    out.push({ value: value ?? null, doc, startLine: lineOf(text, start) });
  }
  return { ok: true, docs: out };
}

/** 1-based line of a field path (e.g. ["spec","replicas"]) in a parsed document, if found. */
export function lineOfPath(text: string, d: ParsedDoc, path: (string | number)[]): number | undefined {
  for (let n = path.length; n > 0; n--) {
    const node = d.doc.getIn(path.slice(0, n), true) as { range?: [number, number, number] } | undefined;
    if (node?.range) return lineOf(text, node.range[0]);
    // getIn on a key path returns the value node; fall back to parents when absent.
  }
  return undefined;
}
