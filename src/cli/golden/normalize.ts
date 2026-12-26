// Normalisation for golden tests: real output (fixtures/real) and simulator
// output both go through the same rules, so values that legitimately differ
// between runs (ids, digests, IPs, ages, timings, sizes) compare equal while
// layout, wording and statuses must match exactly. See docs/FIXTURES.md.

export type Rule = readonly [RegExp, string];

/** Individual rules, applied in the order of DEFAULT_RULES. */
export const RULES = {
  /** RFC 3339 / RFC 3339 nano timestamps. */
  rfc3339: [/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})/g, '<time>'],
  /** nginx error-log style "2026/03/02 09:00:00". */
  slashTime: [/\b\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}\b/g, '<time>'],
  /** Common log format "[02/Mar/2026:09:00:05 +0000]". */
  clfTime: [/\b\d{2}\/[A-Z][a-z]{2}\/\d{4}:\d{2}:\d{2}:\d{2} [+-]\d{4}/g, '<time>'],
  /** sha256 digests (with prefix). */
  digest: [/sha256:[0-9a-f]{64}/g, '<id>'],
  /** UIDs (RFC 4122). */
  uid: [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, '<uid>'],
  /** BuildKit context refs in checksum errors ("abcd-1234::xyz..."). */
  buildRef: [/\b[0-9a-z-]+::[0-9a-z]+\b/g, '<id>'],
  /** Full 64-hex ids (containers, images). */
  hex64: [/\b[0-9a-f]{64}\b/g, '<id>'],
  /** Short 12-hex ids (`docker ps`, `docker images`, push/pull layer ids). */
  hex12: [/\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{12}\b/g, '<id>'],
  /** IPv4 addresses. */
  ipv4: [/\b\d{1,3}(\.\d{1,3}){3}\b/g, '<ip>'],
  /** Docker's builder instance name. */
  builder: [/building with "[^"]+" instance/g, 'building with "<builder>" instance'],
  builderTty: [/\bdocker:[a-z0-9-]+\b/g, 'docker:<builder>'],
  /** BuildKit step log timestamps ("#8 0.288 "). */
  stepTime: [/^(#\d+) \d+\.\d{3}( |$)/gm, '$1 <t>$2'],
  /** Timings with a fraction of seconds ("0.3s") and milliseconds ("159ms"). */
  timing: [/\b\d+\.\d+s\b|\b\d+ms\b/g, '<t>'],
  /** Docker's human durations ("2 seconds", "Less than a second", "About a minute"). */
  dockerAge: [
    /\b(Less than a second|About an? (minute|hour)|\d+ (second|minute|hour|day|week|month|year)s?)\b/g,
    '<age>',
  ],
  /** kubectl ages ("12s", "5m3s", "3h", "2d5h"). */
  kubeAge: [/\b\d+[smhdy](\d+[smh])?\b/g, '<age>'],
  /** Sizes ("188B", "12.3kB", "2.73MB", "1.2GiB"). */
  size: [/\b\d+(\.\d+)?(B|kB|KB|MB|GB|TB|KiB|MiB|GiB)\b/g, '<size>'],
} satisfies Record<string, Rule>;

export const DEFAULT_RULES: Rule[] = [
  RULES.rfc3339,
  RULES.slashTime,
  RULES.clfTime,
  RULES.digest,
  RULES.uid,
  RULES.buildRef,
  RULES.hex64,
  RULES.hex12,
  RULES.ipv4,
  RULES.builder,
  RULES.builderTty,
  RULES.stepTime,
  RULES.timing,
  RULES.dockerAge,
  RULES.kubeAge,
  RULES.size,
];

export function normalize(text: string, rules: readonly Rule[] = DEFAULT_RULES): string {
  let out = text;
  for (const [re, replacement] of rules) out = out.replace(re, replacement);
  return out
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n+$/, '');
}

/**
 * Split a column table into cells using the header's column positions
 * (header cells are separated by 2+ spaces; data cells start where their
 * header starts, which also holds for right-aligned columns because those
 * end at or before the next column start). Cells are trimmed.
 */
export function tableCells(text: string): string[][] {
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  if (lines.length === 0) return [];
  const header = lines[0]!;
  const starts: number[] = [];
  const re = /\S+(?: \S+)*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(header))) starts.push(m.index);
  return lines.map((line) =>
    starts.map((s, i) => line.slice(s, i + 1 < starts.length ? starts[i + 1] : undefined).trim()),
  );
}

/** One `$ command` block of a fixture file. */
export interface FixtureBlock {
  command: string;
  /** Combined stdout + stderr. */
  output: string;
  exitCode: number;
  /** `# ` note lines that follow the block (without the "# "). */
  notes: string[];
}

/** Parse a fixtures/real/*.txt file (format in docs/FIXTURES.md). */
export function parseFixture(content: string): FixtureBlock[] {
  const blocks: FixtureBlock[] = [];
  const lines = content.split('\n');
  let i = 0;
  while (i < lines.length && !lines[i]!.startsWith('$ ')) i++;
  while (i < lines.length) {
    const command = lines[i]!.slice(2);
    i++;
    const out: string[] = [];
    while (i < lines.length && !/^\[exit \d+\]$/.test(lines[i]!)) out.push(lines[i++]!);
    const exitCode = Number(/\d+/.exec(lines[i] ?? '[exit 0]')![0]);
    i++;
    const notes: string[] = [];
    while (i < lines.length && !lines[i]!.startsWith('$ ')) {
      if (lines[i]!.startsWith('# ')) notes.push(lines[i]!.slice(2));
      i++;
    }
    blocks.push({ command, output: out.join('\n'), exitCode, notes });
  }
  return blocks;
}
