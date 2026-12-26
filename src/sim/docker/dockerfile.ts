// Dockerfile parser: splits a Dockerfile into instructions the way BuildKit's
// frontend does (comments, line continuations, exec vs shell form) and
// reports parse errors and build-check warnings with BuildKit's wording.

export const KNOWN_INSTRUCTIONS = [
  'add',
  'arg',
  'cmd',
  'copy',
  'entrypoint',
  'env',
  'expose',
  'from',
  'healthcheck',
  'label',
  'maintainer',
  'onbuild',
  'run',
  'shell',
  'stopsignal',
  'user',
  'volume',
  'workdir',
];

export interface Instruction {
  /** Upper-case keyword: "RUN". */
  name: string;
  /** Text after the keyword with continuations joined (BuildKit keeps the indentation). */
  args: string;
  /** 1-based line the instruction starts on. */
  line: number;
  /** As BuildKit displays it: keyword upper-cased + args ("RUN npm install"). */
  display: string;
  /** Exec form (JSON array of strings), when the args are one. */
  json?: string[];
  /** Keyword exactly as written (for the casing check). */
  rawKeyword: string;
}

export interface BuildWarning {
  rule: string;
  message: string;
  line: number;
}

export interface DockerfileParseError {
  /** e.g. "dockerfile parse error on line 3: unknown instruction: COPPY (did you mean copy?)". */
  message: string;
  line: number;
}

export type ParseDockerfileResult =
  | { ok: true; instructions: Instruction[]; warnings: BuildWarning[] }
  | { ok: false; error: DockerfileParseError };

export function parseDockerfile(text: string): ParseDockerfileResult {
  const lines = text.split(/\r?\n/);
  const instructions: Instruction[] = [];
  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i]!;
    const trimmed = rawLine.trim();
    // Blank lines, comments and parser directives (# syntax=...) are skipped.
    if (trimmed === '' || trimmed.startsWith('#')) {
      i++;
      continue;
    }
    const startLine = i + 1;
    let joined = rawLine.replace(/^\s+/, '');
    while (/\\\s*$/.test(joined) && i + 1 < lines.length) {
      joined = joined.replace(/\\\s*$/, '');
      i++;
      // Comment lines inside a continuation are dropped.
      while (i < lines.length && /^\s*#/.test(lines[i]!)) i++;
      if (i < lines.length) joined += lines[i]!;
    }
    joined = joined.replace(/\\\s*$/, '');
    i++;
    const m = /^(\S+)\s*([\s\S]*)$/.exec(joined)!;
    const rawKeyword = m[1]!;
    const args = m[2]!.replace(/\s+$/, '');
    const lower = rawKeyword.toLowerCase();
    if (!KNOWN_INSTRUCTIONS.includes(lower)) {
      const suggestion = suggest(lower);
      return {
        ok: false,
        error: {
          line: startLine,
          message: `dockerfile parse error on line ${startLine}: unknown instruction: ${rawKeyword}${suggestion ? ` (did you mean ${suggestion}?)` : ''}`,
        },
      };
    }
    const name = rawKeyword.toUpperCase();
    const instr: Instruction = {
      name,
      args,
      line: startLine,
      display: `${name} ${args}`.trim(),
      rawKeyword,
    };
    const json = parseJsonArray(args);
    if (json) instr.json = json;
    const argError = checkArgs(instr);
    if (argError) {
      return {
        ok: false,
        error: { line: startLine, message: `dockerfile parse error on line ${startLine}: ${argError}` },
      };
    }
    instructions.push(instr);
  }
  if (instructions.length === 0) {
    return { ok: false, error: { line: 0, message: 'the Dockerfile cannot be empty' } };
  }
  return { ok: true, instructions, warnings: checks(instructions) };
}

function checkArgs(instr: Instruction): string | undefined {
  const words = instr.args.split(/\s+/).filter(Boolean);
  switch (instr.name) {
    case 'FROM':
      if (words.length !== 1 && !(words.length === 3 && words[1]!.toLowerCase() === 'as')) {
        return 'FROM requires either one or three arguments';
      }
      return undefined;
    case 'WORKDIR':
      return words.length === 0 ? 'WORKDIR requires exactly one argument' : undefined;
    case 'COPY':
    case 'ADD': {
      const n = instr.json ? instr.json.length : words.filter((w) => !w.startsWith('--')).length;
      if (n < 2) {
        return `${instr.name} requires at least two arguments, but only ${n === 0 ? 'zero were' : 'one was'} provided. Destination could not be determined`;
      }
      return undefined;
    }
    case 'ENV':
    case 'LABEL':
      return words.length === 0 ? `${instr.name} requires at least one argument` : undefined;
    case 'EXPOSE':
    case 'RUN':
    case 'USER':
    case 'STOPSIGNAL':
      return words.length === 0 ? `${instr.name} requires at least one argument` : undefined;
    default:
      return undefined;
  }
}

function checks(instructions: Instruction[]): BuildWarning[] {
  const warnings: BuildWarning[] = [];
  const upper = instructions.filter((x) => x.rawKeyword === x.rawKeyword.toUpperCase()).length;
  const majorityUpper = upper * 2 >= instructions.length;
  for (const instr of instructions) {
    const isUpper = instr.rawKeyword === instr.rawKeyword.toUpperCase();
    const isLower = instr.rawKeyword === instr.rawKeyword.toLowerCase();
    if ((majorityUpper && !isUpper) || (!majorityUpper && !isLower)) {
      warnings.push({
        rule: 'ConsistentInstructionCasing',
        line: instr.line,
        message: `Command '${instr.rawKeyword}' should match the case of the command majority (${majorityUpper ? 'uppercase' : 'lowercase'})`,
      });
    }
    if ((instr.name === 'CMD' || instr.name === 'ENTRYPOINT') && !instr.json) {
      warnings.push({
        rule: 'JSONArgsRecommended',
        line: instr.line,
        message: `JSON arguments recommended for ${instr.name} to prevent unintended behavior related to OS signals`,
      });
    }
    if (instr.name === 'ENV' && !/^\s*[^\s=]+=/.test(instr.args)) {
      warnings.push({
        rule: 'LegacyKeyValueFormat',
        line: instr.line,
        message: '"ENV key=value" should be used instead of legacy "ENV key value" format',
      });
    }
    if (instr.name === 'MAINTAINER') {
      warnings.push({
        rule: 'MaintainerDeprecated',
        line: instr.line,
        message: 'Maintainer instruction is deprecated in favor of using label',
      });
    }
  }
  return warnings.sort((a, b) => a.line - b.line);
}

/** `["node", "server.js"]` → ["node", "server.js"]; anything else → undefined (shell form). */
export function parseJsonArray(args: string): string[] | undefined {
  const t = args.trim();
  if (!t.startsWith('[')) return undefined;
  try {
    const v: unknown = JSON.parse(t);
    if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v as string[];
  } catch {
    return undefined;
  }
  return undefined;
}

/** ENV/LABEL arguments → ordered key/value pairs (both `k=v k2="v 2"` and legacy `k v`). */
export function parseKeyValues(args: string): [string, string][] {
  const t = args.trim();
  if (!/^[^\s=]+=/.test(t)) {
    const m = /^(\S+)\s+([\s\S]*)$/.exec(t);
    return m ? [[m[1]!, m[2]!]] : [[t, '']];
  }
  const out: [string, string][] = [];
  let i = 0;
  while (i < t.length) {
    while (t[i] === ' ' || t[i] === '\t') i++;
    if (i >= t.length) break;
    let key = '';
    while (i < t.length && t[i] !== '=' && !/\s/.test(t[i]!)) key += t[i++];
    let value = '';
    if (t[i] === '=') {
      i++;
      let quote: string | null = null;
      while (i < t.length) {
        const ch = t[i]!;
        if (quote) {
          if (ch === quote) quote = null;
          else if (ch === '\\' && quote === '"' && i + 1 < t.length) value += t[++i];
          else value += ch;
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (/\s/.test(ch)) break;
        else if (ch === '\\' && i + 1 < t.length) value += t[++i];
        else value += ch;
        i++;
      }
    }
    out.push([key, value]);
  }
  return out;
}

function suggest(word: string): string | undefined {
  let best: string | undefined;
  let bestDist = Infinity;
  for (const cand of KNOWN_INSTRUCTIONS) {
    const d = levenshtein(word, cand);
    if (d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  return bestDist <= 2 && bestDist < word.length ? best : undefined;
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]!;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length]!;
}
