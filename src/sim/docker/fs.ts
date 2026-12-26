// Path and filesystem helpers for image filesystems and the build context.
// Image paths are absolute; directories are implied by file paths or stored
// explicitly as keys ending in "/".

import type { DockerFs } from './types';

/** Normalise an absolute or relative path ("./a//b/../c" → "a/c"; "/x/." → "/x"). */
export function normPath(p: string): string {
  const abs = p.startsWith('/');
  const parts: string[] = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  const joined = parts.join('/');
  return abs ? `/${joined}` : joined;
}

/** Resolve `rel` against the absolute directory `base`. */
export function resolvePath(base: string, rel: string): string {
  return normPath(rel.startsWith('/') ? rel : `${base}/${rel}`);
}

export function dirname(p: string): string {
  const n = normPath(p);
  const i = n.lastIndexOf('/');
  if (i <= 0) return n.startsWith('/') ? '/' : '';
  return n.slice(0, i);
}

export function basename(p: string): string {
  const n = normPath(p);
  return n.slice(n.lastIndexOf('/') + 1);
}

/** Root-level directories every Linux image has. */
const STANDARD_DIRS = [
  '/bin',
  '/dev',
  '/etc',
  '/home',
  '/lib',
  '/media',
  '/mnt',
  '/opt',
  '/proc',
  '/root',
  '/run',
  '/sbin',
  '/srv',
  '/sys',
  '/tmp',
  '/usr',
  '/var',
];

export function isFile(fs: DockerFs, path: string): boolean {
  const n = normPath(path);
  return !n.endsWith('/') && fs[n] !== undefined;
}

export function isDir(fs: DockerFs, path: string): boolean {
  const n = normPath(path);
  if (n === '/' || STANDARD_DIRS.includes(n)) return true;
  if (fs[`${n}/`] !== undefined) return true;
  const prefix = `${n}/`;
  return Object.keys(fs).some((k) => k.startsWith(prefix));
}

export function exists(fs: DockerFs, path: string): boolean {
  return isFile(fs, path) || isDir(fs, path);
}

/** Names directly inside a directory, sorted (directories without a trailing slash, like `ls`). */
export function listDir(fs: DockerFs, path: string): string[] {
  const n = normPath(path);
  const prefix = n === '/' ? '/' : `${n}/`;
  const names = new Set<string>();
  if (n === '/') for (const d of STANDARD_DIRS) names.add(d.slice(1));
  for (const key of Object.keys(fs)) {
    if (!key.startsWith(prefix)) continue;
    const rest = key.slice(prefix.length);
    const name = rest.split('/')[0];
    if (name) names.add(name);
  }
  return [...names].sort();
}

/** Add a directory marker (and nothing else). */
export function mkdir(fs: DockerFs, path: string): void {
  const n = normPath(path);
  if (n === '/' || isDir(fs, n)) return;
  fs[`${n}/`] = { content: '' };
}

/** Shell-style glob for one path segment: `*`, `?` and `[abc]`. */
export function globToRegExp(pattern: string): RegExp {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else if (ch === '[') {
      const end = pattern.indexOf(']', i);
      if (end > i) {
        re += `[${pattern.slice(i + 1, end).replace(/^!/, '^')}]`;
        i = end;
      } else re += '\\[';
    } else re += ch.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

export function hasGlob(p: string): boolean {
  return /[*?[]/.test(p);
}

/** Does a relative path match a glob pattern segment by segment (`**` matches any number of segments)? */
export function matchPath(pattern: string, path: string): boolean {
  const pp = normPath(pattern).split('/').filter(Boolean);
  const sp = path.split('/').filter(Boolean);
  const go = (i: number, j: number): boolean => {
    if (i === pp.length) return j === sp.length;
    if (pp[i] === '**') {
      for (let k = j; k <= sp.length; k++) if (go(i + 1, k)) return true;
      return false;
    }
    if (j === sp.length) return false;
    return globToRegExp(pp[i]!).test(sp[j]!) && go(i + 1, j + 1);
  };
  return go(0, 0);
}

/** Bytes of a string as UTF-8. */
export function byteLength(s: string): number {
  return new TextEncoder().encode(s).length;
}
