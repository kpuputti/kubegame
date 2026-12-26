// Turning a parsed manifest (plain JSON from YAML) into a typed object,
// with the same checks the real API server does on decode: known kind and
// version, strict fields, value types.

import { KNOWN_UNSUPPORTED_RESOURCES, KINDS, type KindInfo } from '../kinds/registry';
import { checkSchema } from '../kinds/schema';
import type { KubeObject } from '../types';

export type DecodeResult =
  | {
      ok: true;
      info: KindInfo;
      manifest: Record<string, unknown>;
      name: string;
      namespace: string;
      warnings: string[];
    }
  | { ok: false; error: string; code: 'missing' | 'noMatch' | 'unsupported' | 'strict' | 'type' };

/**
 * Decode one manifest. `source` is the file name used in error messages.
 * `exists` tells whether the object already exists (create vs patch wording).
 */
export function decodeManifest(
  raw: unknown,
  source: string,
  exists: (info: KindInfo, name: string, ns: string) => boolean,
): DecodeResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      ok: false,
      code: 'missing',
      error: `error: error validating "${source}": error validating data: [apiVersion not set, kind not set]; if you choose to ignore these errors, turn validation off with --validate=false`,
    };
  }
  const m = raw as Record<string, unknown>;
  const missing: string[] = [];
  if (typeof m.apiVersion !== 'string' || !m.apiVersion) missing.push('apiVersion not set');
  if (typeof m.kind !== 'string' || !m.kind) missing.push('kind not set');
  if (missing.length) {
    return {
      ok: false,
      code: 'missing',
      error: `error: error validating "${source}": error validating data: ${missing.length > 1 ? `[${missing.join(', ')}]` : missing[0]}; if you choose to ignore these errors, turn validation off with --validate=false`,
    };
  }
  const kind = m.kind as string;
  const apiVersion = m.apiVersion as string;
  const meta = (typeof m.metadata === 'object' && m.metadata !== null ? m.metadata : {}) as Record<
    string,
    unknown
  >;
  const name = typeof meta.name === 'string' ? meta.name : '';
  const namespace = typeof meta.namespace === 'string' ? meta.namespace : 'default';

  const info = KINDS.find((k) => k.kind === kind);
  if (!info) {
    const unsupported = Object.values(KNOWN_UNSUPPORTED_RESOURCES).includes(kind);
    if (unsupported) {
      return {
        ok: false,
        code: 'unsupported',
        error: `kubegame: kind "${kind}" is not supported in this simulator yet.`,
      };
    }
    return {
      ok: false,
      code: 'noMatch',
      error: `error: resource mapping not found for name: "${name}" namespace: "" from "${source}": no matches for kind "${kind}" in version "${apiVersion}"\nensure CRDs are installed first`,
    };
  }
  if (info.apiVersion !== apiVersion) {
    return {
      ok: false,
      code: 'noMatch',
      error: `error: resource mapping not found for name: "${name}" namespace: "" from "${source}": no matches for kind "${kind}" in version "${apiVersion}"\nensure CRDs are installed first`,
    };
  }
  if (!info.creatable) {
    return {
      ok: false,
      code: 'unsupported',
      error: `kubegame: creating ${info.kind} objects directly is not supported in this simulator (controllers create them for you).`,
    };
  }

  const issues = checkSchema(m, kind);
  const version = apiVersion.split('/').pop()!;
  const verb = exists(info, name, namespace) ? 'patching' : 'creating';
  const typeIssue = issues.find((i) => i.kind === 'type');
  if (typeIssue) {
    return {
      ok: false,
      code: 'type',
      error: `Error from server (BadRequest): error when ${verb} "${source}": ${kind} in version "${version}" cannot be handled as a ${kind}: json: ${typeIssue.detail}`,
    };
  }
  const unknown = issues.filter((i) => i.kind === 'unknown');
  if (unknown.length) {
    return {
      ok: false,
      code: 'strict',
      error: `Error from server (BadRequest): error when ${verb} "${source}": ${kind} in version "${version}" cannot be handled as a ${kind}: strict decoding error: ${unknown.map((u) => `unknown field "${u.path}"`).join(', ')}`,
    };
  }
  const warnings = issues
    .filter((i) => i.kind === 'unmodeled')
    .map((i) => `kubegame: "${i.path}" is a real field, but this simulator stores it without acting on it.`);
  return { ok: true, info, manifest: m, name, namespace, warnings };
}

/** Build a fresh object from a decoded manifest (server ignores status and system metadata on create). */
export function objectFromManifest(
  info: KindInfo,
  m: Record<string, unknown>,
  namespace: string,
): KubeObject {
  const meta = (m.metadata ?? {}) as Record<string, unknown>;
  const obj = {
    apiVersion: info.apiVersion,
    kind: info.kind,
    metadata: {
      name: (meta.name as string | undefined) ?? '',
      ...(info.namespaced ? { namespace } : {}),
      uid: '',
      resourceVersion: '0',
      creationTimestamp: 0,
      ...(meta.generateName ? { generateName: meta.generateName as string } : {}),
      ...(meta.labels ? { labels: structuredClone(meta.labels as Record<string, string>) } : {}),
      ...(meta.annotations
        ? { annotations: structuredClone(meta.annotations as Record<string, string>) }
        : {}),
    },
    spec: structuredClone((m.spec ?? {}) as object),
    status: {},
  };
  return obj as unknown as KubeObject;
}
