// What a container's process does: resolve the command (entrypoint + cmd)
// against the image filesystem and the lesson's programs, the way the real
// runtimes would (node/python script lookup, missing modules, npm scripts,
// shell one-liners, small utilities like ls and cat).

import { interpretCommand } from '../shell';
import { SIM_EPOCH_MS } from '../time';
import type { EnvVar } from '../types';
import { basename, dirname, isDir, isFile, listDir, normPath, resolvePath } from './fs';
import { readPackageJson, SITE_PACKAGES, splitWords } from './runStep';
import { envToVars, expandTemplate } from './template';
import type { DockerBehaviour, DockerImage, ProgramSpec } from './types';

export const NODE_VERSION_STRING = 'v24.24.0';

/** The sample app in fixtures/apps/hello: logs its port, greets, logs each request. */
export const HELLO_PROGRAM: ProgramSpec = {
  startupLogs: ['listening on port ${PORT:-3000}'],
  listen: ['${PORT:-3000}'],
  response: '${GREETING:-${greeting}}\n',
  requestLog: '${method} ${path}',
  sourceVars: { greeting: "GREETING \\|\\| '([^']*)'" },
};

export const DEFAULT_PROGRAMS: Record<string, ProgramSpec> = { 'server.js': HELLO_PROGRAM };

export interface ProcessContext {
  image: DockerImage;
  /** "KEY=value" entries: image ENV + `-e`. */
  env: string[];
  programs: Record<string, ProgramSpec>;
  containerId: string;
  /** Sim time the process starts. */
  time: number;
}

export type ProcessResult =
  { ok: true; behaviour: DockerBehaviour } | { ok: false; error: string; exitCode: number };

const OCI_PREFIX =
  'failed to create task for container: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: error during container init: ';

const exitNow = (lines: string[], exitCode = 0, stream: 'out' | 'err' = 'out'): DockerBehaviour => ({
  startupLogs: lines,
  exitAfterSeconds: 0,
  exitCode,
  logStream: stream,
});

export function resolveProcess(argv: string[], ctx: ProcessContext): ProcessResult {
  return dispatch(argv, ctx, 0);
}

function dispatch(argv: string[], ctx: ProcessContext, depth: number): ProcessResult {
  const [cmd, ...rest] = argv;
  if (!cmd) return { ok: true, behaviour: exitNow([]) };
  const image = ctx.image;
  const name = basename(cmd);
  const workdir = image.config.workdir || '/';

  // Entrypoint wrappers of the official images.
  if (name === 'docker-entrypoint.sh' && image.binaries.includes('node')) {
    const first = rest[0];
    if (first === undefined) return dispatch(['node'], ctx, depth + 1);
    if (first.startsWith('-') || !isExecutable(first, ctx))
      return dispatch(['node', ...rest], ctx, depth + 1);
    return dispatch(rest, ctx, depth + 1);
  }
  if (name === 'docker-entrypoint.sh' && image.binaries.includes('nginx')) {
    if (rest[0] === 'nginx' || rest[0] === 'nginx-debug') return { ok: true, behaviour: image.behaviour };
    return dispatch(rest, ctx, depth + 1);
  }
  if (cmd === '/entrypoint.sh' && image.binaries.includes('registry')) {
    if (rest[0] === undefined || /\.(ya?ml|json)$/.test(rest[0]))
      return { ok: true, behaviour: image.behaviour };
    return dispatch(rest, ctx, depth + 1);
  }

  if (!isExecutable(cmd, ctx)) {
    const detail = cmd.includes('/')
      ? `exec: "${cmd}": stat ${cmd}: no such file or directory`
      : `exec: "${cmd}": executable file not found in $PATH`;
    return { ok: false, error: `${OCI_PREFIX}${detail}`, exitCode: 127 };
  }

  // A script file in the image (e.g. ./start.sh) runs through the shell interpreter.
  const asPath = resolvePath(workdir, cmd);
  if (cmd.includes('/') && isFile(image.fs, asPath)) {
    const script = image.fs[asPath]!.content.replace(/^#!.*\n/, '');
    return { ok: true, behaviour: shellBehaviour(['sh', '-c', script], ctx) };
  }

  switch (name) {
    case 'node':
      return { ok: true, behaviour: nodeProcess(rest, ctx) };
    case 'python':
    case 'python3':
    case 'python3.13':
      return { ok: true, behaviour: pythonProcess(name, rest, ctx) };
    case 'npm':
      return npmProcess(rest, ctx, depth);
    case 'nginx':
    case 'registry':
      return { ok: true, behaviour: image.behaviour };
    case 'sh':
    case 'ash':
    case 'bash': {
      if (rest[0] === '-c' && depth < 4) {
        const script = (rest[1] ?? '').trim();
        const execd = script.replace(/^exec\s+/, '');
        const words = splitWords(execd);
        if (!/[;&|<>`$(]/.test(execd) && ['node', 'python', 'python3', 'npm'].includes(words[0] ?? '')) {
          const inner = dispatch(words, ctx, depth + 1);
          // The shell stays PID 1 (unless it exec'd): it ignores SIGTERM.
          if (inner.ok && execd === script) inner.behaviour = { ...inner.behaviour, ignoresSigterm: true };
          return inner;
        }
      }
      return { ok: true, behaviour: shellBehaviour(argv, ctx) };
    }
    default: {
      const util = utility(name, rest, ctx);
      if (util) return { ok: true, behaviour: util };
      return { ok: true, behaviour: shellBehaviour(argv, ctx) };
    }
  }
}

function isExecutable(cmd: string, ctx: ProcessContext): boolean {
  const { image } = ctx;
  if (cmd.includes('/')) {
    if (image.binaries.includes(cmd)) return true;
    if (isFile(image.fs, resolvePath(image.config.workdir || '/', cmd))) return true;
    // e.g. /usr/local/bin/node, /bin/sh
    return /^\/(usr\/)?(local\/)?s?bin\/[^/]+$/.test(cmd) && image.binaries.includes(basename(cmd));
  }
  return image.binaries.includes(cmd);
}

function envVars(ctx: ProcessContext): EnvVar[] {
  const vars = envToVars(ctx.env);
  const list: EnvVar[] = [];
  const path = vars.PATH;
  if (path !== undefined) list.push({ name: 'PATH', value: path });
  list.push({ name: 'HOSTNAME', value: ctx.containerId.slice(0, 12) });
  for (const [k, v] of Object.entries(vars)) if (k !== 'PATH') list.push({ name: k, value: v });
  list.push({ name: 'HOME', value: '/root' });
  return list;
}

function shellBehaviour(argv: string[], ctx: ProcessContext): DockerBehaviour {
  const b = interpretCommand(argv, envVars(ctx));
  // Unknown long-running process: runs until stopped; as PID 1 it ignores SIGTERM.
  return { ...(b ?? { startupLogs: [] }), ignoresSigterm: true };
}

// ---- node ---------------------------------------------------------------------

function nodeStack(): string[] {
  return [
    '    at Function._resolveFilename (node:internal/modules/cjs/loader:1383:15)',
    '    at defaultResolveImpl (node:internal/modules/cjs/loader:1025:19)',
    '    at resolveForCJSWithHooks (node:internal/modules/cjs/loader:1030:22)',
    '    at Function._load (node:internal/modules/cjs/loader:1192:37)',
    '    at TracingChannel.traceSync (node:diagnostics_channel:328:14)',
    '    at wrapModuleLoad (node:internal/modules/cjs/loader:237:24)',
    '    at Function.executeUserEntryPoint [as runMain] (node:internal/modules/run_main:171:5)',
    '    at node:internal/main/run_main_module:36:49 {',
  ];
}

export function nodeMissingModule(module: string, requireStack: string[]): string[] {
  return [
    'node:internal/modules/cjs/loader:1386',
    '  throw err;',
    '  ^',
    '',
    `Error: Cannot find module '${module}'`,
    ...(requireStack.length > 0 ? ['Require stack:', ...requireStack.map((p) => `- ${p}`)] : []),
    ...nodeStack(),
    "  code: 'MODULE_NOT_FOUND',",
    `  requireStack: [${requireStack.length > 0 ? ` ${requireStack.map((p) => `'${p}'`).join(', ')} ` : ''}]`,
    '}',
    '',
    `Node.js ${NODE_VERSION_STRING}`,
  ];
}

function nodeProcess(args: string[], ctx: ProcessContext): DockerBehaviour {
  const { image } = ctx;
  const workdir = image.config.workdir || '/';
  if (args.includes('-v') || args.includes('--version')) return exitNow([NODE_VERSION_STRING]);
  if (args.some((a) => a === '-e' || a === '--eval' || a === '-p' || a === '--print')) return exitNow([]);
  const scriptArg = args.find((a) => !a.startsWith('-'));
  // No script and no TTY: the REPL reads EOF from stdin and exits.
  if (scriptArg === undefined) return exitNow([]);
  const requested = resolvePath(workdir, scriptArg);
  const candidates = [requested, `${requested}.js`, `${requested}/index.js`];
  const found = candidates.find((p) => isFile(image.fs, p));
  if (!found) return exitNow(nodeMissingModule(requested, []), 1, 'err');
  const program = findProgram(found, ctx);
  if (program) {
    for (const mod of program.requires ?? []) {
      if (!nodeModuleExists(image, dirname(found), mod)) {
        return exitNow(nodeMissingModule(mod, [found]), 1, 'err');
      }
    }
    return programBehaviour(program, found, ctx);
  }
  return guessBehaviour(image.fs[found]!.content, /\.listen\(|createServer\(/);
}

function nodeModuleExists(image: DockerImage, fromDir: string, mod: string): boolean {
  let dir = fromDir;
  for (;;) {
    if (isDir(image.fs, `${dir === '/' ? '' : dir}/node_modules/${mod}`)) return true;
    if (dir === '/' || dir === '') return false;
    dir = dirname(dir);
  }
}

// ---- python ---------------------------------------------------------------------

function pythonProcess(invokedAs: string, args: string[], ctx: ProcessContext): DockerBehaviour {
  const { image } = ctx;
  const workdir = image.config.workdir || '/';
  const mIdx = args.indexOf('-m');
  if (mIdx >= 0) {
    if (args[mIdx + 1] === 'http.server') {
      const port = Number(args[mIdx + 2] ?? '8000') || 8000;
      return {
        startupLogs: [`Serving HTTP on 0.0.0.0 port ${port} (http://0.0.0.0:${port}/) ...`],
        listensOn: [port],
        staticRoot: workdir,
        serverName: 'SimpleHTTP/0.6 Python/3.13.9',
        requestLog: '172.17.0.1 - - [${pyTime}] "${method} ${path} HTTP/1.1" ${status} -',
        ignoresSigterm: true,
        logStream: 'err',
      };
    }
    return exitNow([]);
  }
  if (args.includes('--version') || args.includes('-V')) return exitNow(['Python 3.13.9']);
  if (args.includes('-c')) return exitNow([]);
  const scriptArg = args.find((a) => !a.startsWith('-'));
  if (scriptArg === undefined) return exitNow([]);
  const path = resolvePath(workdir, scriptArg);
  if (!isFile(image.fs, path)) {
    return exitNow(
      [`${invokedAs}: can't open file '${path}': [Errno 2] No such file or directory`],
      2,
      'err',
    );
  }
  const content = image.fs[path]!.content;
  const program = findProgram(path, ctx);
  if (program) {
    for (const mod of program.requires ?? []) {
      const modDir = mod.toLowerCase().replace(/-/g, '_');
      if (!isDir(image.fs, `${SITE_PACKAGES}/${modDir}`) && !isDir(image.fs, `${workdir}/${modDir}`)) {
        return exitNow(pythonMissingModule(path, content, mod), 1, 'err');
      }
    }
    return programBehaviour(program, path, ctx);
  }
  return guessBehaviour(content, /app\.run\(|serve_forever\(|uvicorn\.run\(/);
}

function pythonMissingModule(path: string, content: string, mod: string): string[] {
  const lines = content.split('\n');
  const re = new RegExp(`^\\s*(from\\s+${mod}\\b|import\\s+${mod}\\b)`);
  const idx = Math.max(
    0,
    lines.findIndex((l) => re.test(l)),
  );
  return [
    'Traceback (most recent call last):',
    `  File "${path}", line ${idx + 1}, in <module>`,
    `    ${(lines[idx] ?? `import ${mod}`).trim()}`,
    `ModuleNotFoundError: No module named '${mod}'`,
  ];
}

// ---- npm ----------------------------------------------------------------------

function npmProcess(args: string[], ctx: ProcessContext, depth: number): ProcessResult {
  const { image } = ctx;
  const workdir = image.config.workdir || '/';
  const sub = args[0];
  if (sub !== 'start' && sub !== 'run' && sub !== 'test' && sub !== 'run-script') {
    return { ok: true, behaviour: exitNow([]) };
  }
  const scriptName = sub === 'run' || sub === 'run-script' ? args[1] : sub;
  const pkgPath = normPath(`${workdir}/package.json`);
  const read = readPackageJson(image.fs, workdir);
  const logPath = `/root/.npm/_logs/${new Date(SIM_EPOCH_MS + ctx.time * 1000).toISOString().replace(/[:.]/g, '_')}-debug-0.log`;
  if (read.kind !== 'ok') {
    return {
      ok: true,
      behaviour: exitNow(
        [
          'npm error code ENOENT',
          'npm error syscall open',
          `npm error path ${pkgPath}`,
          'npm error errno -2',
          `npm error enoent Could not read package.json: Error: ENOENT: no such file or directory, open '${pkgPath}'`,
          'npm error enoent This is related to npm not being able to find a file.',
          'npm error enoent',
          `npm error A complete log of this run can be found in: ${logPath}`,
        ],
        254,
        'err',
      ),
    };
  }
  let script = scriptName ? read.pkg.scripts?.[scriptName] : undefined;
  // npm's default start script.
  if (!script && scriptName === 'start' && isFile(image.fs, `${workdir}/server.js`))
    script = 'node server.js';
  if (!script) {
    return {
      ok: true,
      behaviour: exitNow(
        [
          `npm error Missing script: "${scriptName ?? ''}"`,
          'npm error',
          'npm error To see a list of scripts, run:',
          'npm error   npm run',
          `npm error A complete log of this run can be found in: ${logPath}`,
        ],
        1,
        'err',
      ),
    };
  }
  const header = ['', `> ${read.pkg.name ?? ''}@${read.pkg.version ?? ''} ${scriptName}`, `> ${script}`, ''];
  const inner = dispatch(['sh', '-c', script], ctx, depth + 1);
  if (!inner.ok) return inner;
  return {
    ok: true,
    behaviour: {
      ...inner.behaviour,
      startupLogs: [...header, ...inner.behaviour.startupLogs],
      // npm forwards SIGTERM to the script and exits with 128+15.
      ignoresSigterm: false,
      stopExitCode: 143,
    },
  };
}

// ---- programs -------------------------------------------------------------------

function findProgram(path: string, ctx: ProcessContext): ProgramSpec | undefined {
  const file = ctx.image.fs[path];
  const workdir = ctx.image.config.workdir || '/';
  const rel = path.startsWith(`${workdir}/`) ? path.slice(workdir.length + 1) : undefined;
  return (
    ctx.programs[path] ??
    (file?.source !== undefined ? ctx.programs[file.source] : undefined) ??
    (rel !== undefined ? ctx.programs[rel] : undefined)
  );
}

function programBehaviour(p: ProgramSpec, path: string, ctx: ProcessContext): DockerBehaviour {
  const source = ctx.image.fs[path]?.content ?? '';
  const vars: Record<string, string> = {};
  for (const [name, pattern] of Object.entries(p.sourceVars ?? {})) {
    const m = new RegExp(pattern).exec(source);
    vars[name] = m?.[1] ?? '';
  }
  const env = envToVars(ctx.env);
  Object.assign(vars, env);
  const t = (s: string) => expandTemplate(s, vars);
  const missing = (p.requiresEnv ?? []).find((r) => !env[r.name]);
  if (missing) return exitNow(missing.logs.map(t), missing.exitCode ?? 1, 'err');
  const b: DockerBehaviour = {
    startupLogs: (p.startupLogs ?? []).map(t),
    ignoresSigterm: p.ignoresSigterm ?? true,
    vars,
  };
  if (p.exitAfterSeconds !== undefined) b.exitAfterSeconds = p.exitAfterSeconds;
  if (p.exitCode !== undefined) b.exitCode = p.exitCode;
  if (p.exitLogs) b.exitLogs = p.exitLogs.map(t);
  if (p.stopExitCode !== undefined) b.stopExitCode = p.stopExitCode;
  if (p.readyAfterSeconds !== undefined) b.readyAfterSeconds = p.readyAfterSeconds;
  if (p.response !== undefined) b.response = t(p.response);
  if (p.requestLog !== undefined) b.requestLog = p.requestLog;
  if (p.logStream) b.logStream = p.logStream;
  if (p.listen) {
    b.listensOn = p.listen
      .map((x) => (typeof x === 'number' ? x : Number(t(x))))
      .filter((n) => Number.isInteger(n) && n > 0);
  }
  return b;
}

/** A script with no configured program: servers keep running silently, other scripts exit 0. */
function guessBehaviour(content: string, serverPattern: RegExp): DockerBehaviour {
  if (serverPattern.test(content)) return { startupLogs: [], ignoresSigterm: true };
  return exitNow([]);
}

// ---- small utilities ------------------------------------------------------------

function formatDate(time: number): string {
  const d = new Date(SIM_EPOCH_MS + time * 1000);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${days[d.getUTCDay()]} ${months[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, ' ')} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC ${d.getUTCFullYear()}`;
}

function utility(name: string, args: string[], ctx: ProcessContext): DockerBehaviour | undefined {
  const { image } = ctx;
  const workdir = image.config.workdir || '/';
  const gnu = image.binaries.includes('bash');
  switch (name) {
    case 'ls': {
      const targets = args.filter((a) => !a.startsWith('-'));
      const dir = resolvePath(workdir, targets[0] ?? '.');
      if (isFile(image.fs, dir)) return exitNow([targets[0]!]);
      if (!isDir(image.fs, dir)) {
        const shown = targets[0] ?? '.';
        return exitNow(
          [
            gnu
              ? `ls: cannot access '${shown}': No such file or directory`
              : `ls: ${shown}: No such file or directory`,
          ],
          gnu ? 2 : 1,
          'err',
        );
      }
      const all = args.some((a) => /^-\w*a/.test(a));
      const names = listDir(image.fs, dir).filter((n) => all || !n.startsWith('.'));
      return exitNow(names);
    }
    case 'cat': {
      const lines: string[] = [];
      for (const a of args) {
        const p = resolvePath(workdir, a);
        if (!isFile(image.fs, p)) {
          return exitNow(
            [
              ...lines,
              gnu
                ? `cat: ${a}: No such file or directory`
                : `cat: can't open '${a}': No such file or directory`,
            ],
            1,
            'err',
          );
        }
        lines.push(...image.fs[p]!.content.replace(/\n$/, '').split('\n'));
      }
      return exitNow(lines);
    }
    case 'pwd':
      return exitNow([workdir]);
    case 'whoami':
      return exitNow([image.config.user || 'root']);
    case 'id':
      return exitNow(['uid=0(root) gid=0(root) groups=0(root)']);
    case 'hostname':
      return exitNow([ctx.containerId.slice(0, 12)]);
    case 'uname':
      if (args.includes('-a')) {
        return exitNow([
          `Linux ${ctx.containerId.slice(0, 12)} 6.8.0-generic #1 SMP PREEMPT_DYNAMIC aarch64 Linux`,
        ]);
      }
      if (args.includes('-m')) return exitNow(['aarch64']);
      if (args.includes('-r')) return exitNow(['6.8.0-generic']);
      return exitNow(['Linux']);
    case 'date':
      return exitNow([formatDate(ctx.time)]);
    default:
      return undefined;
  }
}
