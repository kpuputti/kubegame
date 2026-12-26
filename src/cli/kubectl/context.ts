// Shared plumbing for kubectl subcommands: output, API call log, flag
// parsing with kubectl's error wording, resource name resolution.

import { tick } from '../../sim/tick';
import { KNOWN_UNSUPPORTED_RESOURCES, resolveResource, type KindInfo } from '../../sim/kinds/registry';
import type { ApiError, SimEvent, SimState } from '../../sim/types';
import { parseFlags, type FlagSpec, type FlagValues } from '../flags';
import { notSupported, type ApiCall, type OutputChunk } from '../types';

export class KubectlError extends Error {
  constructor(
    message: string,
    readonly exitCode = 1,
  ) {
    super(message);
  }
}

export class Kctx {
  output: OutputChunk[] = [];
  apiCalls: ApiCall[] = [];
  events: SimEvent[] = [];
  ticks = 0;
  namespace = 'default';
  allNamespaces = false;

  constructor(public state: SimState) {}

  out(text: string): void {
    this.output.push({ stream: 'out', text, ...(this.ticks ? { atTick: this.ticks } : {}) });
  }
  err(text: string): void {
    this.output.push({ stream: 'err', text, ...(this.ticks ? { atTick: this.ticks } : {}) });
  }
  call(verb: ApiCall['verb'], kind: string, name?: string): void {
    this.apiCalls.push({ verb, kind, ...(name ? { name } : {}), namespace: this.namespace });
  }
  /** Let the cluster run for one second (commands that wait, like `rollout status`). */
  advance(): void {
    const r = tick(this.state);
    this.state = r.state;
    this.events.push(...r.events);
    this.ticks++;
  }
}

/** Throw an API error as kubectl prints it. */
export function fail(error: ApiError | string): never {
  throw new KubectlError(typeof error === 'string' ? error : error.message);
}

export const GLOBAL_FLAGS: FlagSpec[] = [
  { name: 'namespace', short: 'n', type: 'string' },
  { name: 'context', type: 'string', unsupported: true },
  { name: 'kubeconfig', type: 'string', unsupported: true },
  { name: 'server', short: 's', type: 'string', unsupported: true },
  { name: 'cluster', type: 'string', unsupported: true },
  { name: 'user', type: 'string', unsupported: true },
  { name: 'v', short: 'v', type: 'string', unsupported: true },
  { name: 'help', short: 'h', type: 'bool' },
];

/**
 * Parse flags for a subcommand. `usage` is the command path for the
 * "See 'kubectl <usage> --help'" hint.
 */
export function parse(
  ctx: Kctx,
  words: string[],
  specs: FlagSpec[],
  usage: string,
): { flags: FlagValues; args: string[]; rest: string[] } {
  const r = parseFlags(words, [...specs, ...GLOBAL_FLAGS]);
  if (!r.ok) {
    const e = r.error;
    const short = e.flag.length === 2 && !e.flag.startsWith('--');
    let msg: string;
    if (e.kind === 'unknown') {
      msg = short
        ? `error: unknown shorthand flag: '${e.flag[1]}' in ${e.flag}`
        : `error: unknown flag: ${e.flag}`;
    } else if (e.kind === 'missingValue') {
      msg = short
        ? `error: flag needs an argument: '${e.flag[1]}' in ${e.flag}`
        : `error: flag needs an argument: ${e.flag}`;
    } else {
      msg = `error: invalid argument "${e.value}" for "${short ? `${e.flag}, --${specs.find((s) => s.short === e.flag[1])?.name ?? ''}` : e.flag}" flag: strconv.ParseInt: parsing "${e.value}": invalid syntax`;
    }
    throw new KubectlError(`${msg}\nSee 'kubectl ${usage} --help' for usage.`);
  }
  if (r.seenUnsupported.length) {
    throw new KubectlError(notSupported(`the ${r.seenUnsupported[0]} flag`));
  }
  if (r.flags.help) {
    throw new KubectlError(
      `kubegame: help pages are not available in this simulator. Try the cheat sheet, or \`kubectl explain\`.`,
      0,
    );
  }
  const ns = r.flags.namespace;
  if (typeof ns === 'string') {
    if (ns === 'kube-system') {
      throw new KubectlError(
        'kubegame: the simulator runs the control plane outside the cluster, so kube-system is empty here. ' +
          'On a cluster built with kubeadm or kind you would see pods such as etcd, kube-apiserver, ' +
          'kube-scheduler, kube-controller-manager, kube-proxy and CoreDNS in it.',
      );
    }
    if (ns !== 'default') {
      throw new KubectlError(
        `kubegame: only the "default" namespace exists in this simulator (asked for "${ns}").`,
      );
    }
    ctx.namespace = ns;
  }
  return { flags: r.flags, args: r.args, rest: r.afterDashDash };
}

/** Resolve a typed resource ("po", "deployments.apps"); errors like kubectl. */
export function resolveKind(typed: string): KindInfo {
  const info = resolveResource(typed);
  if (info) return info;
  const unsupported = KNOWN_UNSUPPORTED_RESOURCES[typed.toLowerCase()];
  if (unsupported)
    throw new KubectlError(`kubegame: ${unsupported} objects are not supported in this simulator yet.`);
  throw new KubectlError(`error: the server doesn't have a resource type "${typed}"`);
}

/** Split "TYPE NAME..." / "TYPE/NAME ..." / "TYPE1,TYPE2" arguments. */
export interface ResourceArgs {
  /** Groups in the order typed. */
  groups: { info: KindInfo; names: string[] }[];
}

export function resourceArgs(args: string[], usage: string): ResourceArgs {
  if (!args.length) {
    throw new KubectlError(
      `You must specify the type of resource to ${usage}. Use "kubectl api-resources" for a complete list of supported resources.\n\nerror: Required resource not specified.\nUse "kubectl explain <resource>" for a detailed description of that resource (e.g. kubectl explain pods).\nSee 'kubectl ${usage} -h' for help and examples`,
    );
  }
  const groups: ResourceArgs['groups'] = [];
  if (args.every((a) => a.includes('/'))) {
    for (const a of args) {
      const [type, name] = a.split('/', 2) as [string, string];
      if (!name)
        throw new KubectlError(`error: arguments in resource/name form must have a single resource and name`);
      const info = resolveKind(type);
      const g = groups.find((x) => x.info.kind === info.kind);
      if (g) g.names.push(name);
      else groups.push({ info, names: [name] });
    }
    return { groups };
  }
  if (args.some((a) => a.includes('/'))) {
    throw new KubectlError(
      `error: there is no need to specify a resource type as a separate argument when passing arguments in resource/name form (e.g. 'kubectl get resource/<resource_name>' instead of 'kubectl get resource resource/<resource_name>'`,
    );
  }
  const [types, ...names] = args as [string, ...string[]];
  for (const t of types.split(',')) {
    const info = resolveKind(t);
    if (!groups.some((g) => g.info.kind === info.kind)) groups.push({ info, names: [...names] });
  }
  return { groups };
}
