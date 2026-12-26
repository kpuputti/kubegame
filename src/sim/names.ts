// Name, uid and hash generation in the same alphabets real Kubernetes uses.

import { hashString, nextInt, nextUint32, type RngState } from './rng';

/**
 * apimachinery's rand.String alphabet: no vowels (avoids words) and no
 * look-alike characters. Used for generateName suffixes (5 chars) and
 * pod-template-hash values.
 */
export const SAFE_ALPHABET = 'bcdfghjklmnpqrstvwxz2456789';

export function randomSuffix(rng: RngState, length = 5): string {
  let out = '';
  for (let i = 0; i < length; i++) out += SAFE_ALPHABET[nextInt(rng, SAFE_ALPHABET.length)];
  return out;
}

/** RFC 4122 v4-style uid from the seeded RNG. */
export function randomUid(rng: RngState): string {
  const hex = (n: number, len: number) => n.toString(16).padStart(len, '0').slice(-len);
  const a = nextUint32(rng);
  const b = nextUint32(rng);
  const c = nextUint32(rng);
  const d = nextUint32(rng);
  return [
    hex(a, 8),
    hex(b >>> 16, 4),
    hex(0x4000 | (b & 0x0fff), 4),
    hex(0x8000 | (c & 0x3fff), 4),
    hex(c >>> 16, 4) + hex(d, 8),
  ].join('-');
}

/**
 * Deterministic pod-template-hash: real Kubernetes hashes the pod template
 * with FNV-32a and encodes it with SAFE_ALPHABET, giving 8-10 chars. We hash
 * the canonical JSON of the template (plus a collision count) the same way.
 */
export function templateHash(template: unknown, collisionCount = 0): string {
  let h = hashString(canonicalJson(template) + (collisionCount ? `#${collisionCount}` : ''));
  let out = '';
  while (out.length < 10) {
    out += SAFE_ALPHABET[h % SAFE_ALPHABET.length];
    h = Math.floor(h / SAFE_ALPHABET.length);
    if (h === 0) h = hashString(out);
  }
  return out;
}

/** JSON with sorted keys so equal objects hash equally. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

const DNS1123_LABEL = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const DNS1123_SUBDOMAIN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/;

/** Returns the real API server's validation message, or undefined when valid. */
export function validateDns1123Subdomain(name: string): string | undefined {
  if (name.length > 253) return 'must be no more than 253 characters';
  if (!DNS1123_SUBDOMAIN.test(name)) {
    return "a lowercase RFC 1123 subdomain must consist of lower case alphanumeric characters, '-' or '.', and must start and end with an alphanumeric character (e.g. 'example.com', regex used for validation is '[a-z0-9]([-a-z0-9]*[a-z0-9])?(\\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*')";
  }
  return undefined;
}

export function validateDns1123Label(name: string): string | undefined {
  if (name.length > 63) return 'must be no more than 63 characters';
  if (!DNS1123_LABEL.test(name)) {
    return "a lowercase RFC 1123 label must consist of lower case alphanumeric characters or '-', and must start and end with an alphanumeric character (e.g. 'my-name',  or '123-abc', regex used for validation is '[a-z0-9]([-a-z0-9]*[a-z0-9])?')";
  }
  return undefined;
}
