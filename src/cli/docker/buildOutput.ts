// Rendering a BuildReport like BuildKit: `--progress=plain` (the log format
// in fixtures/real/docker/build*.txt) and the final frame of the TTY view
// that `--progress=auto` shows in a terminal.

import type { BuildReport, BuildVertex } from '../../sim/docker/build';

export const BUILDER = 'default';

const secs = (n: number) => `${n.toFixed(1)}s`;

function plainVertex(v: BuildVertex, n: number): string[] {
  const lines = [`#${n} ${v.name}`];
  for (const s of v.subs)
    lines.push(`#${n} ${s.text}${s.seconds !== undefined ? ` ${secs(s.seconds)}` : ''} done`);
  for (const l of v.logs) lines.push(`#${n} ${l.at.toFixed(3)} ${l.text}`);
  if (v.status === 'cached') lines.push(`#${n} CACHED`);
  else if (v.status === 'error') lines.push(`#${n} ERROR: ${v.error ?? ''}`);
  else lines.push(`#${n} DONE ${secs(v.seconds)}`);
  return lines;
}

function warningsBlock(r: BuildReport): string[] {
  if (r.warnings.length === 0) return [];
  const n = r.warnings.length;
  return [
    '',
    ` ${n} warning${n === 1 ? '' : 's'} found (use docker --debug to expand):`,
    ...r.warnings.map((w) => ` - ${w.rule}: ${w.message} (line ${w.line})`),
  ];
}

/** The "------ > [4/5] RUN npm ci: ... ------" box, the Dockerfile excerpt and the final ERROR line. */
export function renderBuildError(r: BuildReport): string {
  return errorBlock(r).join('\n');
}

function errorBlock(r: BuildReport): string[] {
  const lines: string[] = [];
  if (r.failedVertex !== undefined) {
    const v = r.vertices[r.failedVertex]!;
    lines.push('------', ` > ${v.name}:`);
    for (const l of v.logs.slice(-10)) lines.push(`${l.at.toFixed(3)} ${l.text}`);
    lines.push('------');
  }
  if (r.errorLines) {
    const [first, last] = r.errorLines;
    const src = r.dockerfileText.split(/\r?\n/);
    if (src[src.length - 1] === '') src.pop();
    const from = Math.max(1, first - 2);
    const to = Math.min(src.length, last + 2);
    lines.push(`${r.dockerfileName}:${first === last ? first : `${first}-${last}`}`, '--------------------');
    for (let i = from; i <= to; i++) {
      const mark = i >= first && i <= last ? '>>> ' : '    ';
      lines.push(`${String(i).padStart(4)} | ${mark}${src[i - 1] ?? ''}`);
    }
    lines.push('--------------------');
  }
  lines.push(`ERROR: ${r.error ?? ''}`);
  return lines;
}

/** Progress output (and warnings); the error part comes from renderBuildError. */
export function renderPlain(r: BuildReport): string {
  const blocks: string[] = [];
  if (r.vertices.length > 0) {
    blocks.push(`#0 building with "${BUILDER}" instance using docker driver`);
    r.vertices.forEach((v, i) => blocks.push(plainVertex(v, i + 1).join('\n')));
  }
  const lines = blocks.join('\n\n').split('\n');
  if (blocks.length === 0) lines.length = 0;
  lines.push(...warningsBlock(r));
  return lines.join('\n');
}

/** Fit `left` and `right` into `width` columns, cutting `left` when needed. */
function fit(left: string, right: string, width: number): string {
  const room = width - right.length - 1;
  const l = left.length > room ? left.slice(0, room) : left;
  return `${l.padEnd(room)} ${right}`;
}

export function renderTty(r: BuildReport, width = 80): string {
  const lines: string[] = [];
  if (r.vertices.length > 0) {
    const done = r.vertices.length;
    const total = Math.max(done, r.totalVertices);
    const shownTotal = r.ok ? done : total;
    lines.push(
      fit(
        `[+] Building ${secs(r.totalSeconds)} (${done}/${shownTotal}) FINISHED`,
        `docker:${BUILDER}`,
        width,
      ),
    );
    for (const v of r.vertices) {
      const prefix = v.status === 'cached' ? 'CACHED ' : v.status === 'error' ? 'ERROR ' : '';
      lines.push(fit(` => ${prefix}${v.name}`, secs(v.seconds), width));
      for (const s of v.subs) lines.push(fit(` => => ${s.text}`, secs(s.seconds ?? 0), width));
    }
  }
  lines.push(...warningsBlock(r));
  return lines.join('\n');
}
