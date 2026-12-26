// kubectl explain, version, cluster-info, api-resources

import { KINDS } from '../../../sim/kinds/registry';
import { lookupField, schemaFor, type FieldSchema } from '../../../sim/kinds/schema';
import { bool, str } from '../../flags';
import { table } from '../../tabwriter';
import { notSupported } from '../../types';
import type { Kctx } from '../context';
import { KubectlError, parse, resolveKind } from '../context';

export const KUBECTL_CLIENT_VERSION = 'v1.38.0';
export const KUSTOMIZE_VERSION = 'v5.8.3';

function typeName(f: FieldSchema): string {
  switch (f.type) {
    case 'object':
      return f.goStruct ?? 'Object';
    case 'array':
      return `[]${f.items ? typeName(f.items) : 'Object'}`;
    case 'map':
      return 'map[string]string';
    case 'int-or-string':
      return 'IntOrString';
    case 'any':
      return 'Object';
    default:
      return f.type;
  }
}

/** Wrap text to 80 columns with a 4-space indent, like kubectl explain. */
function wrap(text: string, indent = 4, width = 80): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && indent + line.length + 1 + word.length > width) {
      out.push(' '.repeat(indent) + line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(' '.repeat(indent) + line);
  return out;
}

function fieldList(f: FieldSchema): string[] {
  const holder = f.type === 'array' ? f.items : f;
  const fields = holder?.fields;
  if (!fields) return [];
  const out = ['FIELDS:'];
  const names = Object.keys(fields).sort();
  names.forEach((name, i) => {
    const child = fields[name]!;
    out.push(`  ${name}\t<${typeName(child)}>${child.required ? ' -required-' : ''}`);
    out.push(...wrap(child.description));
    if (i < names.length - 1) out.push('');
  });
  return out;
}

export function runExplain(ctx: Kctx, words: string[]): number {
  const { flags, args } = parse(
    ctx,
    words,
    [
      { name: 'recursive', type: 'bool' },
      { name: 'api-version', type: 'string', unsupported: true },
      { name: 'output', short: 'o', type: 'string', unsupported: true },
    ],
    'explain',
  );
  if (!args.length) {
    throw new KubectlError(
      `You must specify the type of resource to explain. Use "kubectl api-resources" for a complete list of supported resources.\n\nerror: Required resource not specified.\nSee 'kubectl explain -h' for help and examples`,
    );
  }
  if (bool(flags, 'recursive')) throw new KubectlError(notSupported('--recursive'));
  const [typed, ...path] = args[0]!.split('.');
  // "deployments.apps.spec" style group suffixes are rare; treat the first segment as the resource.
  const info = resolveKind(typed!);
  const schema = schemaFor(info.kind);
  if (!schema) throw new KubectlError(notSupported(`kubectl explain ${info.plural}`));
  const header = [
    ...(schema.group ? [`GROUP:      ${schema.group}`] : []),
    `KIND:       ${schema.kind}`,
    `VERSION:    ${schema.version}`,
    '',
  ];
  if (!path.length) {
    ctx.out(
      [...header, 'DESCRIPTION:', ...wrap(schema.description), '    ', ...fieldList(schema.root)].join('\n'),
    );
    return 0;
  }
  const found = lookupField(info.kind, path);
  if (!found) {
    throw new KubectlError(`error: field "${path[path.length - 1]}" does not exist`);
  }
  const lines = [
    ...header,
    `FIELD: ${found.name} <${typeName(found.schema)}>`,
    '',
    '',
    'DESCRIPTION:',
    ...wrap(found.schema.description),
    '    ',
  ];
  const fields = fieldList(found.schema);
  ctx.out([...lines, ...fields].join('\n').trimEnd() + (fields.length ? '' : '\n    '));
  return 0;
}

export function runVersion(ctx: Kctx, words: string[]): number {
  const { flags } = parse(
    ctx,
    words,
    [
      { name: 'client', type: 'bool' },
      { name: 'output', short: 'o', type: 'string', unsupported: true },
    ],
    'version',
  );
  const lines = [`Client Version: ${KUBECTL_CLIENT_VERSION}`, `Kustomize Version: ${KUSTOMIZE_VERSION}`];
  if (!bool(flags, 'client')) lines.push(`Server Version: ${ctx.state.config.kubernetesVersion}`);
  ctx.out(lines.join('\n'));
  return 0;
}

export function runClusterInfo(ctx: Kctx, words: string[]): number {
  const { args } = parse(ctx, words, [], 'cluster-info');
  if (args[0] === 'dump') throw new KubectlError(notSupported('kubectl cluster-info dump'));
  ctx.out(
    [
      'Kubernetes control plane is running at https://127.0.0.1:6443',
      'CoreDNS is running at https://127.0.0.1:6443/api/v1/namespaces/kube-system/services/kube-dns:dns/proxy',
      '',
      "To further debug and diagnose cluster problems, use 'kubectl cluster-info dump'.",
    ].join('\n'),
  );
  return 0;
}

export function runApiResources(ctx: Kctx, words: string[]): number {
  const { flags } = parse(
    ctx,
    words,
    [
      { name: 'namespaced', type: 'string' },
      { name: 'output', short: 'o', type: 'string', unsupported: true },
    ],
    'api-resources',
  );
  const ns = str(flags, 'namespaced');
  const rows = [['NAME', 'SHORTNAMES', 'APIVERSION', 'NAMESPACED', 'KIND']];
  const kinds = [...KINDS]
    .filter((k) => ns === undefined || String(k.namespaced) === ns)
    .sort((a, b) => (a.group || '').localeCompare(b.group || '') || a.plural.localeCompare(b.plural));
  for (const k of kinds)
    rows.push([k.plural, k.shortNames.join(','), k.apiVersion, String(k.namespaced), k.kind]);
  ctx.out(table(rows));
  ctx.err('kubegame: only the resource types this simulator supports are listed.');
  return 0;
}
