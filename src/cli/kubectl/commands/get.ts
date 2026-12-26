// kubectl get

import { kindInfo, objectName, type KindInfo } from '../../../sim/kinds/registry';
import { matchesLabelQuery, parseLabelQuery, formatLabels } from '../../../sim/selectors';
import { getObject, listObjects } from '../../../sim/store';
import type { KubeObject } from '../../../sim/types';
import { bool, str } from '../../flags';
import { table } from '../../tabwriter';
import { notSupported } from '../../types';
import { notFound } from '../../../sim/api/objects';
import type { Kctx } from '../context';
import { KubectlError, parse, resolveKind } from '../context';
import { parseFieldSelector } from '../fieldSelector';
import { PRINTERS } from '../printers';
import { ENDPOINTS_DEPRECATION } from '../printers/network';
import { listJson, toApiJson, toJsonText, toYamlText } from '../serialize';

const GET_FLAGS = [
  { name: 'output', short: 'o', type: 'string' as const },
  { name: 'selector', short: 'l', type: 'string' as const },
  { name: 'field-selector', type: 'string' as const },
  { name: 'show-labels', type: 'bool' as const },
  { name: 'all-namespaces', short: 'A', type: 'bool' as const },
  { name: 'no-headers', type: 'bool' as const },
  { name: 'ignore-not-found', type: 'bool' as const },
  { name: 'watch', short: 'w', type: 'bool' as const, unsupported: true },
  { name: 'sort-by', type: 'string' as const, unsupported: true },
  { name: 'label-columns', short: 'L', type: 'string' as const, unsupported: true },
  { name: 'chunk-size', type: 'int' as const, unsupported: true },
];

/** Resource types `kubectl get all` expands to, in kubectl's order. */
const ALL = ['Pod', 'Service', 'Deployment', 'ReplicaSet'] as const;

export type OutputFormat = 'table' | 'wide' | 'yaml' | 'json' | 'name';

export function outputFormat(o: string | undefined, allowed: OutputFormat[]): OutputFormat {
  if (o === undefined) return 'table';
  if ((allowed as string[]).includes(o)) return o as OutputFormat;
  const known = [
    'json',
    'yaml',
    'name',
    'wide',
    'go-template',
    'go-template-file',
    'template',
    'templatefile',
    'jsonpath',
    'jsonpath-as-json',
    'jsonpath-file',
    'custom-columns',
    'custom-columns-file',
    'kyaml',
  ];
  const base = o.split('=')[0]!;
  if (known.includes(base)) throw new KubectlError(notSupported(`-o ${base}`));
  throw new KubectlError(
    `error: unable to match a printer suitable for the output format "${o}", allowed formats are: custom-columns,custom-columns-file,go-template,go-template-file,json,jsonpath,jsonpath-as-json,jsonpath-file,kyaml,name,template,templatefile,wide,yaml`,
  );
}

interface Group {
  info: KindInfo;
  objects: KubeObject[];
}

export function runGet(ctx: Kctx, words: string[]): number {
  const { flags, args } = parse(ctx, words, GET_FLAGS, 'get');
  const format = outputFormat(str(flags, 'output'), ['table', 'wide', 'yaml', 'json', 'name']);
  if (bool(flags, 'all-namespaces')) ctx.allNamespaces = true;
  const labelQuery = str(flags, 'selector');
  const fieldQuery = str(flags, 'field-selector');
  let labelReqs: ReturnType<typeof parseLabelQuery> = [];
  if (labelQuery !== undefined) {
    labelReqs = parseLabelQuery(labelQuery);
  }
  const badSelector = 'error' in labelReqs ? labelReqs.error : undefined;
  const reqs = 'error' in labelReqs ? [] : labelReqs;

  if (!args.length) {
    throw new KubectlError(
      `You must specify the type of resource to get. Use "kubectl api-resources" for a complete list of supported resources.\n\nerror: Required resource not specified.\nUse "kubectl explain <resource>" for a detailed description of that resource (e.g. kubectl explain pods).\nSee 'kubectl get -h' for help and examples`,
    );
  }

  // Parse TYPE[,TYPE] [NAME...] or TYPE/NAME...
  const requests: { info: KindInfo; names: string[] }[] = [];
  let multiType = false;
  if (args.every((a) => a.includes('/'))) {
    for (const a of args) {
      const [type, name] = a.split('/', 2) as [string, string];
      const info = resolveKind(type);
      const r = requests.find((x) => x.info.kind === info.kind);
      if (r) r.names.push(name);
      else requests.push({ info, names: [name] });
    }
    multiType = true;
  } else {
    const [types, ...names] = args as [string, ...string[]];
    for (const t of types.split(',')) {
      if (t === 'all') {
        for (const k of ALL) requests.push({ info: kindInfo(k)!, names });
        multiType = true;
        continue;
      }
      const info = resolveKind(t);
      if (!requests.some((r) => r.info.kind === info.kind)) requests.push({ info, names });
    }
    if (requests.length > 1) multiType = true;
  }

  if (badSelector !== undefined) {
    // kubectl sends the selector as is; the API server rejects it.
    const first = requests[0]!.info;
    const gv = first.group ? `${first.group}/v1` : '/v1';
    throw new KubectlError(
      `Error from server (BadRequest): Unable to find "${gv}, Resource=${first.plural}" that match label selector "${labelQuery}", field selector "${fieldQuery ?? ''}": ${badSelector}`,
    );
  }

  const groups: Group[] = [];
  const errors: string[] = [];
  for (const r of requests) {
    const ns = r.info.namespaced ? ctx.namespace : undefined;
    let objects: KubeObject[];
    ctx.call(r.names.length ? 'get' : 'list', r.info.kind, r.names[0]);
    if (r.names.length) {
      objects = [];
      for (const n of r.names) {
        const o = getObject(ctx.state, r.info.kind, n, ns);
        if (o) objects.push(o);
        else if (!bool(flags, 'ignore-not-found')) errors.push(notFound(r.info, n).message);
      }
    } else {
      objects = listObjects(ctx.state, r.info.kind, ns);
    }
    if (labelQuery !== undefined) objects = objects.filter((o) => matchesLabelQuery(o.metadata.labels, reqs));
    if (fieldQuery !== undefined) {
      const match = parseFieldSelector(r.info.kind, fieldQuery);
      objects = objects.filter(match);
    }
    groups.push({ info: r.info, objects });
  }

  if (groups.some((g) => g.info.kind === 'Endpoints')) ctx.err(ENDPOINTS_DEPRECATION);
  for (const e of errors) ctx.err(e);

  const all = groups.flatMap((g) => g.objects);
  const anyNamed = requests.some((r) => r.names.length);
  if (!all.length) {
    if (!anyNamed && format !== 'yaml' && format !== 'json') {
      ctx.err(ctx.allNamespaces ? 'No resources found' : `No resources found in ${ctx.namespace} namespace.`);
    }
    if (format === 'yaml' || format === 'json') {
      if (!errors.length) {
        const list = listJson([]);
        ctx.out(format === 'json' ? toJsonText(list).trimEnd() : toYamlText(list).trimEnd());
      }
    }
    return errors.length ? 1 : 0;
  }

  switch (format) {
    case 'name':
      for (const o of all) ctx.out(objectName(kindInfo(o.kind)!, o.metadata.name));
      break;
    case 'yaml':
    case 'json': {
      const single = requests.length === 1 && requests[0]!.names.length === 1 && !multiType;
      const value = single ? toApiJson(all[0]!) : listJson(all.map(toApiJson));
      ctx.out((format === 'json' ? toJsonText(value) : toYamlText(value)).trimEnd());
      break;
    }
    default: {
      const blocks: string[] = [];
      for (const g of groups) {
        if (!g.objects.length) continue;
        blocks.push(
          renderTable(ctx, g, {
            wide: format === 'wide',
            showLabels: bool(flags, 'show-labels'),
            prefix: multiType,
            noHeaders: bool(flags, 'no-headers'),
          }),
        );
      }
      ctx.out(blocks.join('\n\n'));
    }
  }
  return errors.length ? 1 : 0;
}

function renderTable(
  ctx: Kctx,
  g: Group,
  opts: { wide: boolean; showLabels: boolean; prefix: boolean; noHeaders: boolean },
): string {
  const p = PRINTERS[g.info.kind];
  const headers = [...p.headers, ...(opts.wide ? p.wideHeaders : []), ...(opts.showLabels ? ['LABELS'] : [])];
  if (ctx.allNamespaces && g.info.namespaced) headers.unshift('NAMESPACE');
  const rows = g.objects.map((o) => {
    const cells = [...p.row(o, ctx.state), ...(opts.wide ? p.wideRow(o, ctx.state) : [])];
    if (opts.prefix && g.info.kind !== 'Event') cells[0] = objectName(g.info, cells[0]!);
    if (opts.showLabels) cells.push(formatLabels(o.metadata.labels));
    if (ctx.allNamespaces && g.info.namespaced) cells.unshift(o.metadata.namespace ?? '');
    return cells;
  });
  return table(opts.noHeaders ? rows : [headers, ...rows]);
}
