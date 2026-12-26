// Shared plumbing for docker subcommands: output, ticking the clock, flag
// parsing with the docker CLI's error wording.

import { tick } from '../../sim/tick';
import type { DockerState } from '../../sim/docker/types';
import type { SimEvent, SimState } from '../../sim/types';
import { parseFlags, type FlagSpec, type FlagValues } from '../flags';
import { notSupported, type OutputChunk } from '../types';

/** Thrown to end a command early with an error message on stderr. */
export class DockerError extends Error {
  constructor(
    message: string,
    readonly exitCode = 1,
  ) {
    super(message);
  }
}

export class Dctx {
  output: OutputChunk[] = [];
  events: SimEvent[] = [];
  ticks = 0;

  constructor(public state: SimState) {}

  get docker(): DockerState {
    return this.state.docker!;
  }

  out(text: string): void {
    this.output.push({ stream: 'out', text, ...(this.ticks ? { atTick: this.ticks } : {}) });
  }
  err(text: string): void {
    this.output.push({ stream: 'err', text, ...(this.ticks ? { atTick: this.ticks } : {}) });
  }
  /** Let the simulation run for one second. */
  advance(): void {
    const r = tick(this.state);
    this.state = r.state;
    this.events.push(...r.events);
    this.ticks++;
  }
}

/** `Usage:` lines of the real docker CLI (docker 29). */
export const USAGE: Record<string, string> = {
  build: 'docker buildx build [OPTIONS] PATH | URL | -',
  images: 'docker images [OPTIONS] [REPOSITORY[:TAG]]',
  run: 'docker run [OPTIONS] IMAGE [COMMAND] [ARG...]',
  ps: 'docker ps [OPTIONS]',
  logs: 'docker logs [OPTIONS] CONTAINER',
  stop: 'docker stop [OPTIONS] CONTAINER [CONTAINER...]',
  rm: 'docker rm [OPTIONS] CONTAINER [CONTAINER...]',
  pull: 'docker pull [OPTIONS] NAME[:TAG|@DIGEST]',
  push: 'docker push [OPTIONS] NAME[:TAG]',
  tag: 'docker tag SOURCE_IMAGE[:TAG] TARGET_IMAGE[:TAG]',
  history: 'docker history [OPTIONS] IMAGE',
};

function commandPath(cmd: string): string {
  return cmd === 'build' ? 'docker buildx build' : `docker ${cmd}`;
}

/** "docker: <msg>\n\nRun 'docker run --help' for more information" (exit 125), as `docker run` prints daemon errors. */
export function runError(message: string, exitCode = 125): DockerError {
  return new DockerError(`docker: ${message}\n\nRun 'docker run --help' for more information`, exitCode);
}

/** Wrong number of arguments. */
export function argCountError(cmd: string, requirement: string): DockerError {
  if (cmd === 'build') {
    return new DockerError(
      `ERROR: "docker buildx build" requires ${requirement}.\nSee 'docker buildx build --help'.\n\nUsage:  ${USAGE.build}\n\nStart a build`,
    );
  }
  return new DockerError(
    `docker: '${commandPath(cmd)}' requires ${requirement}\n\nUsage:  ${USAGE[cmd]}\n\nRun '${commandPath(cmd)} --help' for more information`,
  );
}

export function parse(
  words: string[],
  specs: FlagSpec[],
  cmd: string,
): { flags: FlagValues; args: string[]; rest: string[] } {
  const r = parseFlags(words, [...specs, { name: 'help', type: 'bool' }]);
  if (!r.ok) {
    const e = r.error;
    const short = e.flag.length === 2 && !e.flag.startsWith('--');
    let msg: string;
    if (e.kind === 'unknown') {
      msg = short ? `unknown shorthand flag: '${e.flag[1]}' in ${e.flag}` : `unknown flag: ${e.flag}`;
    } else if (e.kind === 'missingValue') {
      msg = short
        ? `flag needs an argument: '${e.flag[1]}' in ${e.flag}`
        : `flag needs an argument: ${e.flag}`;
    } else {
      msg = `invalid argument "${e.value}" for "${e.flag}" flag: strconv.ParseInt: parsing "${e.value}": invalid syntax`;
    }
    throw new DockerError(
      `${msg}\n\nUsage:  ${USAGE[cmd]}\n\nRun '${commandPath(cmd)} --help' for more information`,
      125,
    );
  }
  if (r.seenUnsupported.length) throw new DockerError(notSupported(`the ${r.seenUnsupported[0]} flag`));
  if (r.flags.help)
    throw new DockerError(
      'kubegame: help pages are not available in this simulator. Try the cheat sheet.',
      0,
    );
  return { flags: r.flags, args: r.args, rest: r.afterDashDash };
}

/** Daemon error ("Error response from daemon: ..."). */
export function daemonError(message: string, exitCode = 1): DockerError {
  return new DockerError(`Error response from daemon: ${message}`, exitCode);
}
