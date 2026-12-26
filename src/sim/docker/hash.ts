// Deterministic ids and digests. Content ids come from hashing their inputs;
// container ids come from the seeded RNG.

import { hashString, nextUint32, seedRng, type RngState } from '../rng';

const hex8 = (n: number) => (n >>> 0).toString(16).padStart(8, '0');

/** A sha256-looking 64-hex digest derived from `seed` (deterministic, not a real sha256). */
export function digestOf(seed: string): string {
  // Hash the seed, then expand it with the seeded PRNG so the hex looks random.
  const rng = seedRng(`${hashString(seed)}:${seed.length}:${hashString(`${seed}#tail`)}`);
  let out = '';
  for (let i = 0; i < 8; i++) out += hex8(nextUint32(rng));
  return out;
}

/** 64 random hex characters from the seeded RNG (container ids). */
export function randomHex64(rng: RngState): string {
  let out = '';
  for (let i = 0; i < 8; i++) out += hex8(nextUint32(rng));
  return out;
}

/** The 12-character short form `docker ps` / `docker images` print. */
export function shortId(id: string): string {
  return id.replace(/^sha256:/, '').slice(0, 12);
}

/** Stable content hash of a string (for cache keys and context change detection). */
export function contentHash(content: string): number {
  return hashString(content);
}
