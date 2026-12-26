// A tiny interpreter for container commands like
//   sh -c 'echo "starting"; sleep 2; exit 1'
// so pods whose command is a shell one-liner behave like they would for
// real (print lines, run for a while, exit with a code). Only `echo`,
// `sleep`, `exit`, `true`, `false`, `printenv` and `$VAR` expansion are
// understood, plus busybox `nslookup` and `wget` when the caller passes a
// network resolver; anything else is treated as a long-running process.

import type { ContainerBehaviour, EnvVar } from './types';

const FOREVER = Number.POSITIVE_INFINITY;

/** Result of a network tool run: its output lines, exit status and how long it took. */
export interface NetResult {
  lines: string[];
  status: number;
  seconds?: number;
}

/** Answers busybox's network tools against the simulated cluster. */
export interface NetResolver {
  nslookup(args: string[]): NetResult;
  wget(args: string[]): NetResult;
}

/** Images that have /bin/sh and the usual utilities (nginx is Debian-based). */
const SHELL_IMAGES = /^(busybox|alpine|ubuntu|debian|nginx)(:|$)/;
/** Images whose default command is a shell (so `-it` with no command asks for a live shell). */
const SHELL_DEFAULT_IMAGES = /^(busybox|alpine|ubuntu|debian)(:|$)/;

export function imageHasShell(image: string): boolean {
  return SHELL_IMAGES.test(stripRegistry(image));
}

export function defaultCommandIsShell(image: string): boolean {
  return SHELL_DEFAULT_IMAGES.test(stripRegistry(image));
}

export function stripRegistry(image: string): string {
  return image.replace(/^docker\.io\/(library\/)?/, '');
}

/**
 * Behaviour for a container whose `command`/`args` override the image's
 * default. Returns undefined when the command isn't something we can
 * interpret (the caller then falls back to the image's behaviour).
 */
export function interpretCommand(
  argv: string[],
  env: EnvVar[] = [],
  net?: NetResolver,
): ContainerBehaviour | undefined {
  if (argv.length === 0) return undefined;
  const [cmd, ...rest] = argv;
  if ((cmd === 'sh' || cmd === '/bin/sh' || cmd === 'bash' || cmd === '/bin/bash') && rest[0] === '-c') {
    return interpretScript(rest[1] ?? '', env, net);
  }
  if (cmd === 'sh' || cmd === '/bin/sh') {
    // A shell with no script and no TTY reads EOF from stdin and exits 0.
    return { startupLogs: [], exitAfterSeconds: 0, exitCode: 0 };
  }
  return interpretScript(argv.map(quoteArg).join(' '), env, net);
}

function quoteArg(a: string): string {
  return /[\s;'"&|$]/.test(a) ? `'${a.replace(/'/g, `'\\''`)}'` : a;
}

interface Step {
  at: number;
  line: string;
}

export function interpretScript(
  script: string,
  env: EnvVar[] = [],
  net?: NetResolver,
): ContainerBehaviour | undefined {
  const vars = Object.fromEntries(env.map((e) => [e.name, e.value ?? '']));
  let usesNetwork = false;
  const done = (steps: Step[], exitAt: number, code: number) => {
    const b = finish(steps, exitAt, code);
    return usesNetwork ? { ...b, usesNetwork } : b;
  };
  let t = 0;
  const lines: Step[] = [];
  let exitCode: number;
  let lastStatus = 0;
  for (const { command, op } of splitCommands(script)) {
    if (op === '&&' && lastStatus !== 0) continue;
    if (op === '||' && lastStatus === 0) continue;
    const words = tokenize(command).map((w) => expand(w, vars));
    const [name, ...args] = words;
    if (!name) continue;
    switch (name) {
      case 'echo': {
        const noNewlineFlag = args[0] === '-n' || args[0] === '-e';
        lines.push({ at: t, line: (noNewlineFlag ? args.slice(1) : args).join(' ') });
        lastStatus = 0;
        break;
      }
      case 'printenv':
      case 'env':
        if (args[0]) lines.push({ at: t, line: vars[args[0]] ?? '' });
        else for (const [k, v] of Object.entries(vars)) lines.push({ at: t, line: `${k}=${v}` });
        lastStatus = 0;
        break;
      case 'sleep': {
        const arg = args[0] ?? '0';
        const secs = arg === 'infinity' ? FOREVER : Number.parseFloat(arg);
        if (Number.isNaN(secs)) return undefined;
        t += secs;
        if (t === FOREVER) return done(lines, FOREVER, 0);
        lastStatus = 0;
        break;
      }
      case 'exit':
        exitCode = Number.parseInt(args[0] ?? String(lastStatus), 10) || 0;
        return done(lines, t, exitCode);
      case 'nslookup':
      case 'wget': {
        if (!net) return done(lines, FOREVER, 0);
        usesNetwork = true;
        const r = name === 'nslookup' ? net.nslookup(args) : net.wget(args);
        t += r.seconds ?? 0;
        for (const line of r.lines) lines.push({ at: t, line });
        lastStatus = r.status;
        break;
      }
      case 'true':
        lastStatus = 0;
        break;
      case 'false':
        lastStatus = 1;
        break;
      case 'tail':
        if (args.includes('-f')) return done(lines, FOREVER, 0);
        return undefined;
      default:
        // Unknown program: assume it is a server that keeps running.
        return done(lines, FOREVER, 0);
    }
  }
  exitCode = lastStatus;
  return done(lines, t, exitCode);
}

// `sh` and `sleep` running as PID 1 have no SIGTERM handler, and the kernel
// doesn't apply default signal actions to PID 1, so they ignore SIGTERM and
// are SIGKILLed when the grace period ends.
function finish(steps: Step[], exitAt: number, exitCode: number): ContainerBehaviour {
  const startupLogs = steps.filter((s) => s.at === 0).map((s) => s.line);
  const later = steps.filter((s) => s.at > 0).map((s) => s.line);
  if (exitAt === FOREVER) return { startupLogs: [...startupLogs, ...later], ignoresSigterm: true };
  return {
    startupLogs,
    exitLogs: later,
    exitAfterSeconds: Math.max(0, Math.round(exitAt)),
    exitCode,
    ignoresSigterm: true,
  };
}

function splitCommands(script: string): { command: string; op: ';' | '&&' | '||' }[] {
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

/** Split a command into words, honouring single and double quotes. Double-quoted text keeps `$VAR` for expansion. */
function tokenize(command: string): string[] {
  const words: string[] = [];
  let cur = '';
  let inWord = false;
  let quote: string | null = null;
  for (const ch of command) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += quote === "'" && ch === '$' ? '\uE000' : ch;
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

function expand(word: string, vars: Record<string, string>): string {
  return word
    .replace(
      /\$\{(\w+)\}|\$(\w+)/g,
      (_, a: string | undefined, b: string | undefined) => vars[(a ?? b)!] ?? '',
    )
    .replace(/\uE000/g, '$');
}
