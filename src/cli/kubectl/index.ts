// kubectl entry point: dispatch a subcommand against a copy of the sim state.

import { settleControllers } from '../../sim/tick';
import type { SimState } from '../../sim/types';
import { notSupported, type CommandResult } from '../types';
import { runApply } from './commands/apply';
import { runDelete } from './commands/delete';
import { runDescribe } from './commands/describe';
import { runCreate, runExpose, runRun } from './commands/generate';
import { runGet } from './commands/get';
import { runApiResources, runClusterInfo, runExplain, runVersion } from './commands/info';
import { runLogs } from './commands/logs';
import { runAnnotate, runLabel, runScale, runSet } from './commands/modify';
import { runRollout } from './commands/rollout';
import { Kctx, KubectlError } from './context';

type Handler = (ctx: Kctx, words: string[]) => number;

export const KUBECTL_COMMANDS: Record<string, Handler> = {
  get: runGet,
  describe: runDescribe,
  apply: runApply,
  create: runCreate,
  run: runRun,
  expose: runExpose,
  scale: runScale,
  delete: runDelete,
  logs: runLogs,
  label: runLabel,
  annotate: runAnnotate,
  set: runSet,
  rollout: runRollout,
  explain: runExplain,
  version: runVersion,
  'cluster-info': runClusterInfo,
  'api-resources': runApiResources,
};

/** Real kubectl commands the simulator doesn't implement. */
export const UNSUPPORTED_COMMANDS = [
  'edit',
  'patch',
  'replace',
  'exec',
  'attach',
  'port-forward',
  'proxy',
  'cp',
  'top',
  'cordon',
  'uncordon',
  'drain',
  'taint',
  'autoscale',
  'certificate',
  'auth',
  'debug',
  'events',
  'diff',
  'kustomize',
  'wait',
  'config',
  'plugin',
  'api-versions',
  'completion',
  'alpha',
];

function levenshtein(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(
        d[i - 1]![j]! + 1,
        d[i]![j - 1]! + 1,
        d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return d[a.length]![b.length]!;
}

function unknownCommand(cmd: string): string {
  const all = [...Object.keys(KUBECTL_COMMANDS), ...UNSUPPORTED_COMMANDS];
  const suggestions = all.filter((c) => levenshtein(cmd, c) <= 2 || c.startsWith(cmd)).sort();
  let msg = `error: unknown command "${cmd}" for "kubectl"`;
  if (suggestions.length) msg += `\n\nDid you mean this?\n${suggestions.map((s) => `\t${s}`).join('\n')}`;
  return msg;
}

/** Run `kubectl <words>`. Never mutates `state`. */
export function runKubectl(state: SimState, words: string[]): CommandResult {
  const ctx = new Kctx(structuredClone(state));
  let exitCode: number;
  // Global flags may come before the subcommand (`kubectl -n default get pods`).
  const lead: string[] = [];
  let i = 0;
  while (i < words.length && words[i]!.startsWith('-')) {
    lead.push(words[i]!);
    if ((words[i] === '-n' || words[i] === '--namespace') && i + 1 < words.length) lead.push(words[++i]!);
    i++;
  }
  const [cmd, ...rest] = words.slice(i);
  try {
    if (!cmd) {
      throw new KubectlError(
        'kubegame: kubectl needs a command, e.g. `kubectl get pods`. Supported: ' +
          Object.keys(KUBECTL_COMMANDS).join(', ') +
          '.',
      );
    }
    const handler = KUBECTL_COMMANDS[cmd];
    if (handler) exitCode = handler(ctx, [...rest, ...lead]);
    else if (UNSUPPORTED_COMMANDS.includes(cmd)) throw new KubectlError(notSupported(`kubectl ${cmd}`));
    else throw new KubectlError(unknownCommand(cmd));
  } catch (e) {
    if (!(e instanceof KubectlError)) throw e;
    ctx.err(e.message);
    exitCode = e.exitCode;
  }
  // Controllers react to API writes right away (see settleControllers).
  if (ctx.apiCalls.some((c) => c.verb !== 'get' && c.verb !== 'list')) {
    ctx.events.push(...settleControllers(ctx.state));
  }
  return {
    state: ctx.state,
    output: ctx.output,
    exitCode,
    events: ctx.events,
    apiCalls: ctx.apiCalls,
    ticks: ctx.ticks,
  };
}
