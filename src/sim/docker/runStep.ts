// Interpreter for Dockerfile RUN commands. Understands the commands lessons
// use (npm install/ci/run, pip install, mkdir, touch, rm, echo, cd, exit,
// false, cat, ls); package managers like apk/apt-get and anything else
// succeed silently. Output lines are what BuildKit shows under the step.

import { toRfc3339 } from '../time';
import { basename, byteLength, isDir, isFile, listDir, mkdir, normPath, resolvePath } from './fs';
import { expandTemplate } from './template';
import type { DockerFs, NpmPackageInfo } from './types';

export interface RunContext {
  /** Mutated in place. */
  fs: DockerFs;
  workdir: string;
  env: Record<string, string>;
  /** Debian-based images print GNU-style error messages. */
  gnu: boolean;
  npmPackages: Record<string, NpmPackageInfo>;
  /** Sim time (for npm's log file name). */
  time: number;
}

export interface RunOutcome {
  exitCode: number;
  /** Output lines with their time offset (seconds) from the step start. */
  output: { at: number; text: string }[];
  durationSeconds: number;
  sizeBytes: number;
  compressedBytes: number;
}

/** Default npm package info for common packages (packages = what `npm install` reports as added). */
export const DEFAULT_NPM_PACKAGES: Record<string, NpmPackageInfo> = {
  express: { packages: 65, sizeBytes: 2_310_000 },
  'node-fetch': { packages: 6, sizeBytes: 420_000 },
  pg: { packages: 13, sizeBytes: 960_000 },
  redis: { packages: 7, sizeBytes: 1_150_000 },
};

const PYPI_VERSIONS: Record<string, string> = {
  flask: '3.1.2',
  requests: '2.32.5',
  fastapi: '0.120.0',
  uvicorn: '0.38.0',
  redis: '7.0.1',
};

/** Size of an empty layer that only touched metadata/a directory. */
const MIN_LAYER = 8192;

interface Exec {
  code: number;
  lines: string[];
  seconds: number;
  size: number;
  compressed: number;
}

const ok = (lines: string[] = [], seconds = 0.05, size = 0, compressed = 0): Exec => ({
  code: 0,
  lines,
  seconds,
  size,
  compressed,
});
const fail = (code: number, lines: string[], seconds = 0.1): Exec => ({
  code,
  lines,
  seconds,
  size: 0,
  compressed: 0,
});

export function runCommand(script: string, ctx: RunContext): RunOutcome {
  const output: { at: number; text: string }[] = [];
  let t = 0.2;
  let size = 0;
  let compressed = 0;
  let cwd = ctx.workdir;
  let last = 0;
  for (const { command, op } of splitScript(script)) {
    if (op === '&&' && last !== 0) continue;
    if (op === '||' && last === 0) continue;
    const words = splitWords(command).map((w) => expandTemplate(w, ctx.env));
    if (words[0] === 'cd') {
      cwd = resolvePath(cwd, words[1] ?? '/root');
      last = 0;
      continue;
    }
    const r = execOne(words, { ...ctx, workdir: cwd });
    for (const line of r.lines) {
      output.push({ at: round3(t), text: line });
      t += 0.001;
    }
    t += r.seconds;
    size += r.size;
    compressed += r.compressed;
    last = r.code;
  }
  return {
    exitCode: last,
    output,
    durationSeconds: Math.round(t * 10) / 10,
    sizeBytes: Math.max(MIN_LAYER, size + MIN_LAYER),
    compressedBytes: Math.max(100, compressed + 100),
  };
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function execOne(words: string[], ctx: RunContext): Exec {
  const [cmd, ...args] = words;
  if (!cmd) return ok();
  switch (cmd) {
    case 'echo':
      return ok([(args[0] === '-n' || args[0] === '-e' ? args.slice(1) : args).join(' ')], 0.01);
    case 'printf':
      return ok([(args[0] ?? '').replace(/\\n$/, '').replace(/\\n/g, '\n')], 0.01);
    case 'true':
    case ':':
      return ok([], 0);
    case 'false':
      return fail(1, [], 0);
    case 'exit':
      return fail(Number.parseInt(args[0] ?? '0', 10) || 0, [], 0);
    case 'mkdir':
      for (const a of args.filter((x) => !x.startsWith('-'))) mkdir(ctx.fs, resolvePath(ctx.workdir, a));
      return ok([], 0.01, 4096, 100);
    case 'touch': {
      let bytes = 0;
      for (const a of args.filter((x) => !x.startsWith('-'))) {
        const p = resolvePath(ctx.workdir, a);
        ctx.fs[p] ??= { content: '' };
        bytes += 4096;
      }
      return ok([], 0.01, bytes, 100);
    }
    case 'rm':
      for (const a of args.filter((x) => !x.startsWith('-'))) {
        const p = resolvePath(ctx.workdir, a);
        for (const key of Object.keys(ctx.fs)) {
          if (key === p || key.startsWith(`${p}/`)) delete ctx.fs[key];
        }
      }
      return ok([], 0.02);
    case 'cat': {
      const lines: string[] = [];
      for (const a of args) {
        const p = resolvePath(ctx.workdir, a);
        const f = isFile(ctx.fs, p) ? ctx.fs[p] : undefined;
        if (!f) {
          return fail(1, [
            ...lines,
            ctx.gnu
              ? `cat: ${a}: No such file or directory`
              : `cat: can't open '${a}': No such file or directory`,
          ]);
        }
        lines.push(...f.content.replace(/\n$/, '').split('\n'));
      }
      return ok(lines, 0.01);
    }
    case 'ls': {
      const target = resolvePath(ctx.workdir, args.find((a) => !a.startsWith('-')) ?? '.');
      if (!isDir(ctx.fs, target)) return ok([], 0.01);
      return ok(listDir(ctx.fs, target), 0.01);
    }
    case 'npm':
      return npm(args, ctx);
    case 'pip':
    case 'pip3':
      return pip(args, ctx);
    case 'python':
    case 'python3':
      if (args[0] === '-m' && (args[1] === 'pip' || args[1] === 'pip3')) return pip(args.slice(2), ctx);
      return ok([], 0.1);
    case 'apk':
    case 'apt-get':
    case 'apt': {
      const pkgs = args.filter(
        (a) => !a.startsWith('-') && !['add', 'install', 'update', 'upgrade'].includes(a),
      );
      return ok([], 0.8 + pkgs.length * 0.3, pkgs.length * 3_200_000, pkgs.length * 1_300_000);
    }
    default:
      // Anything else (sh scripts, chmod, useradd, ...) succeeds silently.
      return ok([], 0.05);
  }
}

// ---- npm --------------------------------------------------------------------

function npmLogPath(time: number): string {
  return `/root/.npm/_logs/${toRfc3339(time).replace(/Z$/, '').replace(/[:.]/g, '_')}_000Z-debug-0.log`;
}

function npmEnoent(ctx: RunContext, pkgPath: string): Exec {
  return fail(254, [
    'npm error code ENOENT',
    'npm error syscall open',
    `npm error path ${pkgPath}`,
    'npm error errno -2',
    `npm error enoent Could not read package.json: Error: ENOENT: no such file or directory, open '${pkgPath}'`,
    'npm error enoent This is related to npm not being able to find a file.',
    'npm error enoent',
    `npm error A complete log of this run can be found in: ${npmLogPath(ctx.time)}`,
  ]);
}

interface PackageJson {
  name?: string;
  version?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

type PkgRead = { kind: 'missing' } | { kind: 'invalid' } | { kind: 'ok'; pkg: PackageJson };

export function readPackageJson(fs: DockerFs, dir: string): PkgRead {
  const f = fs[normPath(`${dir}/package.json`)];
  if (!f) return { kind: 'missing' };
  try {
    const v: unknown = JSON.parse(f.content);
    if (v && typeof v === 'object' && !Array.isArray(v)) return { kind: 'ok', pkg: v as PackageJson };
    return { kind: 'invalid' };
  } catch {
    return { kind: 'invalid' };
  }
}

function npmJsonError(ctx: RunContext, pkgPath: string): Exec {
  return fail(1, [
    'npm error code EJSONPARSE',
    `npm error path ${pkgPath}`,
    'npm error JSON.parse Failed to parse JSON data.',
    'npm error JSON.parse Note: package.json must be actual JSON, not just JavaScript.',
    `npm error A complete log of this run can be found in: ${npmLogPath(ctx.time)}`,
  ]);
}

function npm(args: string[], ctx: RunContext): Exec {
  const sub = args[0];
  const flags = args.filter((a) => a.startsWith('-'));
  const pkgPath = normPath(`${ctx.workdir}/package.json`);
  const read = readPackageJson(ctx.fs, ctx.workdir);
  if (sub === 'install' || sub === 'i' || sub === 'add' || sub === 'ci' || sub === 'clean-install') {
    const isCi = sub === 'ci' || sub === 'clean-install';
    if (read.kind === 'invalid') return npmJsonError(ctx, pkgPath);
    const lockPath = normPath(`${ctx.workdir}/package-lock.json`);
    if (isCi && (read.kind === 'missing' || !ctx.fs[lockPath])) {
      return fail(1, [
        'npm error code EUSAGE',
        'npm error',
        'npm error The `npm ci` command can only install with an existing package-lock.json or',
        'npm error npm-shrinkwrap.json with lockfileVersion >= 1. Run an install with npm@5 or',
        'npm error later to generate a package-lock.json file, then try again.',
        'npm error',
        'npm error Clean install a project',
        'npm error',
        'npm error Usage:',
        'npm error npm ci',
        'npm error',
        'npm error Run "npm help ci" for more info',
        `npm error A complete log of this run can be found in: ${npmLogPath(ctx.time)}`,
      ]);
    }
    const pkg = read.kind === 'ok' ? read.pkg : {};
    const omitDev = flags.some(
      (f) => f === '--omit=dev' || f === '--production' || f === '--only=production',
    );
    const explicit = args.slice(1).filter((a) => !a.startsWith('-'));
    const deps: Record<string, string> = {
      ...pkg.dependencies,
      ...(omitDev ? {} : pkg.devDependencies),
      ...Object.fromEntries(explicit.map((name) => [name.replace(/@[^@/]*$/, '') || name, 'latest'])),
    };
    let added = 0;
    let bytes = 0;
    for (const [name, range] of Object.entries(deps)) {
      const info = ctx.npmPackages[name] ?? { packages: 1, sizeBytes: 120_000 };
      added += info.packages;
      bytes += info.sizeBytes;
      const version = range.replace(/^[\^~>=<\s]+/, '') || '1.0.0';
      ctx.fs[normPath(`${ctx.workdir}/node_modules/${name}/package.json`)] = {
        content: `${JSON.stringify({ name, version })}\n`,
      };
    }
    if (added > 0) {
      ctx.fs[normPath(`${ctx.workdir}/node_modules/.package-lock.json`)] = { content: '{}\n' };
    }
    if (!isCi) {
      ctx.fs[lockPath] ??= {
        content: `${JSON.stringify({ name: pkg.name ?? basename(ctx.workdir), lockfileVersion: 3, requires: true, packages: {} }, null, 2)}\n`,
      };
    }
    const audited = added + 1;
    const seconds = added > 0 ? 1 + added * 0.02 : 0.16;
    const took = seconds >= 1 ? `${Math.round(seconds)}s` : `${Math.round(seconds * 1000)}ms`;
    const summary =
      added > 0
        ? `added ${added} package${added === 1 ? '' : 's'}, and audited ${audited} packages in ${took}`
        : `up to date, audited ${audited} package${audited === 1 ? '' : 's'} in ${took}`;
    const cache = 2_730_000;
    return ok(
      ['', summary, '', 'found 0 vulnerabilities'],
      seconds,
      cache + bytes - MIN_LAYER,
      Math.round(cache * 0.07 + bytes * 0.3),
    );
  }
  if (sub === 'run' || sub === 'start' || sub === 'test' || sub === 'run-script') {
    const scriptName = sub === 'run' || sub === 'run-script' ? args[1] : sub;
    if (read.kind === 'missing') return npmEnoent(ctx, pkgPath);
    if (read.kind === 'invalid') return npmJsonError(ctx, pkgPath);
    if (!scriptName) return ok([], 0.1);
    const script = read.pkg.scripts?.[scriptName];
    if (!script) {
      return fail(1, [
        `npm error Missing script: "${scriptName}"`,
        'npm error',
        'npm error To see a list of scripts, run:',
        'npm error   npm run',
        `npm error A complete log of this run can be found in: ${npmLogPath(ctx.time)}`,
      ]);
    }
    const inner = runCommand(script, ctx);
    const header = [
      '',
      `> ${read.pkg.name ?? ''}@${read.pkg.version ?? ''} ${scriptName}`,
      `> ${script}`,
      '',
    ];
    return {
      code: inner.exitCode,
      lines: [...header, ...inner.output.map((o) => o.text)],
      seconds: inner.durationSeconds,
      size: inner.sizeBytes - MIN_LAYER,
      compressed: inner.compressedBytes,
    };
  }
  return ok([], 0.3);
}

// ---- pip --------------------------------------------------------------------

export const SITE_PACKAGES = '/usr/local/lib/python3.13/site-packages';

function pip(args: string[], ctx: RunContext): Exec {
  if (args[0] !== 'install') return ok([], 0.3);
  const reqs: { name: string; version: string; spec: string; from?: string }[] = [];
  const rest = args.slice(1);
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a === '-r' || a === '--requirement') {
      const file = rest[++i] ?? '';
      const f = ctx.fs[resolvePath(ctx.workdir, file)];
      if (!f) {
        return fail(1, [
          `ERROR: Could not open requirements file: [Errno 2] No such file or directory: '${file}'`,
        ]);
      }
      f.content.split('\n').forEach((line, idx) => {
        const spec = line.replace(/#.*/, '').trim();
        if (!spec) return;
        reqs.push({ ...parseRequirement(spec), from: `-r ${file} (line ${idx + 1})` });
      });
      continue;
    }
    if (a.startsWith('-')) continue;
    reqs.push(parseRequirement(a));
  }
  const lines: string[] = [];
  for (const r of reqs) lines.push(`Collecting ${r.spec}${r.from ? ` (from ${r.from})` : ''}`);
  if (reqs.length > 0) {
    lines.push(`Installing collected packages: ${reqs.map((r) => r.name).join(', ')}`);
    lines.push(`Successfully installed ${reqs.map((r) => `${r.name}-${r.version}`).join(' ')}`);
    lines.push(
      "WARNING: Running pip as the 'root' user can result in broken permissions and conflicting behaviour with the system package manager, possibly rendering your system unusable. It is recommended to use a virtual environment instead: https://pip.pypa.io/warnings/venv. Use the --root-user-action option if you know what you are doing and want to suppress this warning.",
    );
  }
  for (const r of reqs) {
    const mod = r.name.toLowerCase().replace(/-/g, '_');
    ctx.fs[`${SITE_PACKAGES}/${mod}/__init__.py`] = { content: '' };
  }
  return ok(lines, 1 + reqs.length * 0.5, reqs.length * 1_500_000, reqs.length * 520_000);
}

function parseRequirement(spec: string): { name: string; version: string; spec: string } {
  const m = /^([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?\s*(?:==\s*([^\s;,]+))?/.exec(spec);
  const name = m?.[1] ?? spec;
  return { name, spec, version: m?.[2] ?? PYPI_VERSIONS[name.toLowerCase()] ?? '1.0.0' };
}

// ---- shell splitting -----------------------------------------------------------

/** Split a shell script on `&&`, `||`, `;` and newlines (quote-aware). */
export function splitScript(script: string): { command: string; op: ';' | '&&' | '||' }[] {
  const out: { command: string; op: ';' | '&&' | '||' }[] = [];
  let cur = '';
  let quote: string | null = null;
  let op: ';' | '&&' | '||' = ';';
  for (let i = 0; i < script.length; i++) {
    const ch = script[i]!;
    if (quote) {
      if (ch === quote) quote = null;
      cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    const two = script.slice(i, i + 2);
    if (two === '&&' || two === '||' || ch === ';' || ch === '\n') {
      if (cur.trim()) out.push({ command: cur.trim(), op });
      op = two === '&&' ? '&&' : two === '||' ? '||' : ';';
      if (two === '&&' || two === '||') i++;
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push({ command: cur.trim(), op });
  return out;
}

/** Split a command into words, honouring quotes. */
export function splitWords(command: string): string[] {
  const words: string[] = [];
  let cur = '';
  let inWord = false;
  let quote: string | null = null;
  for (const ch of command) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      inWord = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (inWord) words.push(cur);
      cur = '';
      inWord = false;
      continue;
    }
    cur += ch;
    inWord = true;
  }
  if (inWord) words.push(cur);
  return words;
}

/** Bytes a COPY of these files adds to a layer (matches `docker history`: 8.19kB base + 4 KiB blocks). */
export function copyLayerSize(contents: string[]): { size: number; compressed: number } {
  let size = MIN_LAYER;
  let compressed = 100;
  for (const c of contents) {
    const b = byteLength(c);
    size += Math.max(1, Math.ceil(b / 4096)) * 4096;
    compressed += Math.round(b * 0.6) + 60;
  }
  return { size, compressed };
}
