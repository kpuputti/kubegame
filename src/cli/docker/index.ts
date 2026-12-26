// The simulated `docker` CLI. `args` exclude the leading "docker".

import { result, type CommandContext, type CommandResult, notSupported } from '../types';
import { build } from './commands/build';
import { history } from './commands/history';
import { images } from './commands/images';
import { logs } from './commands/logs';
import { ps } from './commands/ps';
import { pull } from './commands/pull';
import { push } from './commands/push';
import { rm } from './commands/rm';
import { run } from './commands/run';
import { stop } from './commands/stop';
import { tag } from './commands/tag';
import { Dctx, DockerError } from './context';

type Handler = (ctx: Dctx, words: string[]) => number;

const COMMANDS: Record<string, Handler> = {
  build,
  images,
  run,
  ps,
  logs,
  stop,
  rm,
  pull,
  push,
  tag,
  history,
};

/** `docker image ls`, `docker container rm`, ... → the top-level command. */
const MANAGEMENT: Record<string, Record<string, string>> = {
  image: {
    build: 'build',
    ls: 'images',
    list: 'images',
    pull: 'pull',
    push: 'push',
    tag: 'tag',
    history: 'history',
  },
  container: { run: 'run', ls: 'ps', list: 'ps', ps: 'ps', logs: 'logs', stop: 'stop', rm: 'rm' },
  buildx: { build: 'build', b: 'build' },
  builder: { build: 'build' },
};

/** Real docker commands the simulator doesn't implement. */
const KNOWN_UNSUPPORTED = [
  'attach',
  'commit',
  'compose',
  'context',
  'cp',
  'create',
  'debug',
  'diff',
  'events',
  'exec',
  'export',
  'import',
  'info',
  'init',
  'inspect',
  'kill',
  'load',
  'login',
  'logout',
  'manifest',
  'network',
  'pause',
  'plugin',
  'port',
  'rename',
  'restart',
  'rmi',
  'save',
  'scout',
  'search',
  'start',
  'stats',
  'swarm',
  'system',
  'top',
  'unpause',
  'update',
  'version',
  'volume',
  'wait',
];

const HELP = `Usage:  docker [OPTIONS] COMMAND

A self-sufficient runtime for containers

kubegame supports these commands:
  build       Build an image from a Dockerfile
  history     Show the history of an image
  images      List images
  logs        Fetch the logs of a container
  ps          List containers
  pull        Download an image from a registry
  push        Upload an image to a registry
  rm          Remove one or more containers
  run         Create and run a new container from an image
  stop        Stop one or more running containers
  tag         Create a tag TARGET_IMAGE that refers to SOURCE_IMAGE`;

export function runDocker(args: string[], context: CommandContext): CommandResult {
  if (!context.state.docker || context.enabled?.docker === false) {
    return result(
      context.state,
      [{ stream: 'err', text: 'kubegame: docker is not available in this lesson.' }],
      1,
    );
  }
  const ctx = new Dctx(structuredClone(context.state));
  const logStart = ctx.state.log.length;
  let exitCode: number;
  try {
    exitCode = dispatch(ctx, args);
  } catch (e) {
    if (!(e instanceof DockerError)) throw e;
    ctx.err(e.message);
    exitCode = e.exitCode;
  }
  const events = ctx.state.log.slice(logStart);
  return result(ctx.state, ctx.output, exitCode, { events, ticks: ctx.ticks });
}

function dispatch(ctx: Dctx, args: string[]): number {
  const [cmd, ...rest] = args;
  if (cmd === undefined || cmd === '--help' || cmd === 'help' || cmd === '-h') {
    ctx.out(HELP);
    return 0;
  }
  if (cmd.startsWith('-')) throw new DockerError(notSupported(`docker ${cmd}`));
  const handler = COMMANDS[cmd];
  if (handler) return handler(ctx, rest);
  const group = MANAGEMENT[cmd];
  if (group) {
    const sub = rest[0];
    const target = sub !== undefined ? group[sub] : undefined;
    if (target) return COMMANDS[target]!(ctx, rest.slice(1));
    throw new DockerError(notSupported(`docker ${cmd}${sub ? ` ${sub}` : ''}`));
  }
  if (KNOWN_UNSUPPORTED.includes(cmd)) throw new DockerError(notSupported(`docker ${cmd}`));
  throw new DockerError(`docker: unknown command: docker ${cmd}\n\nRun 'docker --help' for more information`);
}
