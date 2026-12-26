// Reading `-f` files from the learner's working directory (state.files) and
// decoding them into API objects with kubectl's error wording.

import { decodeManifest, type DecodeResult } from '../../sim/api/manifest';
import { parseYamlDocs } from '../../sim/api/yaml';
import { getObject } from '../../sim/store';
import type { ApiError, SimState } from '../../sim/types';
import { KubectlError } from './context';

export interface LoadedObject {
  source: string;
  decoded: Extract<DecodeResult, { ok: true }>;
}

export function normalisePath(p: string): string {
  return p.replace(/^\.\//, '').replace(/\/+$/, '');
}

/** Files named by -f (a file, or a directory of .yaml/.yml/.json files). */
export function resolveFiles(state: SimState, paths: string[]): string[] {
  const out: string[] = [];
  for (const raw of paths) {
    if (raw === '-')
      throw new KubectlError(
        'kubegame: reading manifests from stdin (-f -) is not supported in this simulator.',
      );
    if (/^https?:\/\//.test(raw))
      throw new KubectlError('kubegame: applying manifests from a URL is not supported in this simulator.');
    const p = normalisePath(raw);
    if (p in state.files) {
      out.push(p);
      continue;
    }
    const prefix = p === '.' || p === '' ? '' : `${p}/`;
    const inDir = Object.keys(state.files)
      .filter(
        (f) => f.startsWith(prefix) && /\.(ya?ml|json)$/.test(f) && !f.slice(prefix.length).includes('/'),
      )
      .sort();
    if (inDir.length && (prefix || p === '.')) {
      out.push(...inDir);
      continue;
    }
    throw new KubectlError(`error: the path "${raw}" does not exist`);
  }
  return out;
}

/**
 * Parse and decode every object in the files. Decode errors for single
 * objects are returned (kubectl reports them and carries on); YAML syntax
 * errors stop everything.
 */
export function loadObjects(state: SimState, files: string[]): { objects: LoadedObject[]; errors: string[] } {
  const objects: LoadedObject[] = [];
  const errors: string[] = [];
  for (const source of files) {
    const text = state.files[source] ?? '';
    const parsed = parseYamlDocs(text);
    if (!parsed.ok) throw new KubectlError(`error: error parsing ${source}: ${parsed.problem.kubectl}`);
    for (const d of parsed.docs) {
      if (d.value === null || d.value === undefined) continue;
      const items =
        typeof d.value === 'object' && (d.value as { kind?: unknown }).kind === 'List'
          ? (((d.value as { items?: unknown[] }).items ?? []) as unknown[])
          : [d.value];
      for (const item of items) {
        const decoded = decodeManifest(item, source, (info, name, ns) =>
          Boolean(getObject(state, info.kind, name, info.namespaced ? ns : undefined)),
        );
        if (decoded.ok) objects.push({ source, decoded });
        else errors.push(decoded.error);
      }
    }
  }
  return { objects, errors };
}

/** 'Error from server (X): …' → 'Error from server (X): error when <verb> "<file>": …'. */
export function whenDoing(error: ApiError, verb: string, source: string): string {
  const m = error.message.match(/^(Error from server \([^)]+\): )([\s\S]*)$/);
  return m ? `${m[1]}error when ${verb} "${source}": ${m[2]}` : error.message;
}
