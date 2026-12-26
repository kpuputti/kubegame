// Image references: "nginx", "nginx:1.27", "docker.io/library/nginx:1.27",
// "localhost:5000/hello:1.0", "user/app". Docker shows the short ("familiar")
// form and resolves it to a fully qualified one.

export interface ImageRef {
  /** Familiar form with tag: "nginx:1.27", "user/app:latest", "localhost:5000/hello:1.0". */
  ref: string;
  /** Familiar repository without tag: "nginx", "localhost:5000/hello". */
  repo: string;
  tag: string;
  /** Registry host: "docker.io" or e.g. "localhost:5000". */
  host: string;
  /** Repository path on the registry: "library/nginx", "user/app", "hello". */
  path: string;
  /** Fully qualified: "docker.io/library/nginx:1.27". */
  full: string;
  /** True when the input had no tag (Docker prints "Using default tag: latest"). */
  defaultTag: boolean;
}

export type RefResult = { ok: true; value: ImageRef } | { ok: false; error: string };

const COMPONENT = /^[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*$/;
const TAG = /^[\w][\w.-]{0,127}$/;

export function parseRef(input: string): RefResult {
  const raw = input.trim();
  if (raw === '' || raw.includes('@') || /\s/.test(raw))
    return { ok: false, error: 'invalid reference format' };
  let rest = raw;
  let host = 'docker.io';
  const firstSlash = rest.indexOf('/');
  if (firstSlash > 0) {
    const first = rest.slice(0, firstSlash);
    if (first.includes('.') || first.includes(':') || first === 'localhost') {
      host = first === 'index.docker.io' ? 'docker.io' : first;
      rest = rest.slice(firstSlash + 1);
    }
  }
  let tag = 'latest';
  let defaultTag = true;
  const colon = rest.lastIndexOf(':');
  if (colon > rest.lastIndexOf('/')) {
    tag = rest.slice(colon + 1);
    rest = rest.slice(0, colon);
    defaultTag = false;
    if (!TAG.test(tag)) return { ok: false, error: 'invalid reference format' };
  }
  let path = rest;
  if (host === 'docker.io' && !path.includes('/')) path = `library/${path}`;
  const components = path.split('/');
  for (const c of components) {
    if (!COMPONENT.test(c)) {
      if (COMPONENT.test(c.toLowerCase())) {
        return { ok: false, error: `invalid reference format: repository name (${path}) must be lowercase` };
      }
      return { ok: false, error: 'invalid reference format' };
    }
  }
  const familiarPath = host === 'docker.io' ? path.replace(/^library\//, '') : path;
  const repo = host === 'docker.io' ? familiarPath : `${host}/${path}`;
  return {
    ok: true,
    value: { ref: `${repo}:${tag}`, repo, tag, host, path, full: `${host}/${path}:${tag}`, defaultTag },
  };
}

/** Normalised ref or undefined when invalid. */
export function normaliseRef(input: string): string | undefined {
  const r = parseRef(input);
  return r.ok ? r.value.ref : undefined;
}

/** "docker.io/library/node:24-alpine" for a familiar ref (as BuildKit prints it). */
export function fullRef(ref: string): string {
  const r = parseRef(ref);
  return r.ok ? r.value.full : ref;
}
