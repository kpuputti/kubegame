// Shell builtins for the lesson terminal: help, clear, echo, pwd, ls, cat
// and curl (to ports published by the simulated Docker host, or a cluster
// node's NodePort). Files are the
// lesson workspace (state.files), paths relative to WORKDIR.

import { outsideRequest } from '../sim/netTools';
import type { SimState } from '../sim/types';
import { curlDocker, parseLocalUrl } from './docker/curl';
import { result, notSupported, type CommandContext, type CommandResult } from './types';

/** The prompt's working directory; workspace files (state.files) live here. */
export const WORKDIR = '/workspace';

type Builtin = (args: string[], context: CommandContext) => CommandResult;

export const BUILTINS: Record<string, Builtin> = {
  help,
  clear: (_args, { state }) => result(state, [], 0, { clear: true }),
  echo: (args, { state }) => {
    const noNewline = args[0] === '-n';
    return result(state, [{ stream: 'out', text: (noNewline ? args.slice(1) : args).join(' ') }]);
  },
  pwd: (_args, { state }) => result(state, [{ stream: 'out', text: WORKDIR }]),
  ls,
  cat,
  curl,
};

export function runBuiltin(name: string, args: string[], context: CommandContext): CommandResult {
  return BUILTINS[name]!(args, context);
}

function help(_args: string[], context: CommandContext): CommandResult {
  const lines = ['Commands you can run here:', ''];
  if (context.enabled?.kubectl !== false)
    lines.push('  kubectl ...   talk to the simulated Kubernetes cluster');
  if (context.state.docker && context.enabled?.docker !== false) {
    lines.push('  docker ...    build and run containers on the simulated Docker host');
  }
  lines.push(
    '  ls [dir]      list files in the workspace',
    '  cat FILE      print a file',
    ...(context.state.docker && context.enabled?.docker !== false
      ? ['  curl URL      request http://localhost:PORT from a published container port']
      : context.state.docker
        ? []
        : ['  curl URL      request http://NODE-IP:PORT from a NodePort Service']),
    '  echo TEXT     print text',
    '  pwd           print the working directory',
    '  clear         clear the screen',
    '',
    'Use ↑/↓ for history and Tab to complete commands, flags and names.',
  );
  return result(context.state, [{ stream: 'out', text: lines.join('\n') }]);
}

/** Workspace-relative path for a path typed at the prompt ("./a", "/workspace/a", "a/" → "a"). */
export function workspacePath(p: string): string | undefined {
  let path = p.startsWith(`${WORKDIR}/`) || p === WORKDIR ? p.slice(WORKDIR.length) : p;
  if (path.startsWith('/')) path = path.replace(/^\/+/, '');
  else if (p.startsWith('/')) return undefined;
  const parts: string[] = [];
  for (const seg of path.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (!parts.length) return undefined;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join('/');
}

/** Names directly inside a workspace directory ('' = root); undefined if it isn't a directory. */
export function listDir(files: Record<string, string>, dir: string): string[] | undefined {
  const prefix = dir ? `${dir}/` : '';
  const names = new Set<string>();
  for (const f of Object.keys(files)) {
    if (!f.startsWith(prefix)) continue;
    names.add(f.slice(prefix.length).split('/')[0]!);
  }
  if (!names.size && dir) return undefined;
  // GNU ls in a UTF-8 locale ignores leading dots and case when sorting.
  return [...names].sort((a, b) => a.replace(/^\./, '').localeCompare(b.replace(/^\./, '')));
}

function ls(args: string[], { state }: CommandContext): CommandResult {
  const flags = args.filter((a) => a.startsWith('-') && a !== '-');
  const paths = args.filter((a) => !a.startsWith('-') || a === '-');
  const all = flags.some((f) => f.includes('a'));
  const bad = flags.find((f) => !/^-[a1]+$/.test(f));
  if (bad) return result(state, [{ stream: 'err', text: notSupported(`ls ${bad}`) }], 2);
  const out: string[] = [];
  const errors: string[] = [];
  const targets = paths.length ? paths : ['.'];
  for (const p of targets) {
    const rel = workspacePath(p);
    const missing = () => errors.push(`ls: cannot access '${p}': No such file or directory`);
    if (rel === undefined) {
      missing();
      continue;
    }
    if (rel in state.files) {
      out.push(p);
      continue;
    }
    const names = listDir(state.files, rel);
    if (!names) {
      missing();
      continue;
    }
    const shown = all ? ['.', '..', ...names] : names.filter((n) => !n.startsWith('.'));
    if (targets.length > 1) out.push(`${p}:`);
    out.push(shown.join('  '));
  }
  const output = [
    ...errors.map((text) => ({ stream: 'err' as const, text })),
    ...out.filter((l) => l !== '').map((text) => ({ stream: 'out' as const, text })),
  ];
  return result(state, output, errors.length ? 2 : 0);
}

function cat(args: string[], { state }: CommandContext): CommandResult {
  if (!args.length)
    return result(
      state,
      [{ stream: 'err', text: 'kubegame: cat needs a file name, e.g. `cat app.yaml`.' }],
      1,
    );
  const output: CommandResult['output'] = [];
  let code = 0;
  for (const p of args) {
    const rel = workspacePath(p);
    if (rel !== undefined && rel in state.files) {
      const text = state.files[rel]!;
      output.push({ stream: 'out', text: text.endsWith('\n') ? text.slice(0, -1) : text });
    } else if (rel !== undefined && listDir(state.files, rel)) {
      output.push({ stream: 'err', text: `cat: ${p}: Is a directory` });
      code = 1;
    } else {
      output.push({ stream: 'err', text: `cat: ${p}: No such file or directory` });
      code = 1;
    }
  }
  return result(state, output, code);
}

/**
 * curl from the learner's terminal to a cluster address. Only a node's IP on
 * a NodePort answers; Pod and ClusterIP addresses aren't reachable from
 * outside the cluster (on a real machine the connection times out).
 */
function curlCluster(state: SimState, ip: string, port: number, path: string): CommandResult {
  const answer = outsideRequest(state, ip, port, path);
  if (answer === 'no-route') {
    const text = `curl: (28) Failed to connect to ${ip} port ${port} after 134000 ms: Could not connect to server`;
    return result(state, [{ stream: 'err', text }], 28);
  }
  if (answer === 'refused') {
    const text = `curl: (7) Failed to connect to ${ip} port ${port} after 0 ms: Could not connect to server`;
    return result(state, [{ stream: 'err', text }], 7);
  }
  // Like curl without -f, the body prints whatever the HTTP status.
  const body = answer.body.endsWith('\n') ? answer.body.slice(0, -1) : answer.body;
  return result(state, body === '' ? [] : [{ stream: 'out', text: body }], 0);
}

const CURL_QUIET_FLAGS = new Set(['-s', '-S', '-sS', '-Ss', '--silent', '--show-error', '-L', '--location']);

function curl(args: string[], context: CommandContext): CommandResult {
  const { state } = context;
  const bad = args.find((a) => a.startsWith('-') && !CURL_QUIET_FLAGS.has(a));
  if (bad) return result(state, [{ stream: 'err', text: notSupported(`curl ${bad}`) }], 2);
  const url = args.find((a) => !a.startsWith('-'));
  if (!url) {
    return result(
      state,
      [{ stream: 'err', text: "curl: try 'curl --help' or 'curl --manual' for more information" }],
      2,
    );
  }
  const local = parseLocalUrl(url, state.docker?.hostname);
  if (!local && !state.docker) {
    const ip = /^(?:https?:\/\/)?(\d+\.\d+\.\d+\.\d+)(?::(\d+))?(\/.*)?$/.exec(url.trim());
    if (ip) return curlCluster(state, ip[1]!, ip[2] ? Number(ip[2]) : 80, ip[3] ?? '/');
  }
  if (local && (!state.docker || context.enabled?.docker === false)) {
    // Nothing listens on the learner's machine when there is no Docker host in the lesson.
    const text = `curl: (7) Failed to connect to ${local.host} port ${local.port} after 0 ms: Could not connect to server`;
    return result(state, [{ stream: 'err', text }], 7);
  }
  return curlDocker(state, url);
}
