// A small cobra/pflag-like flag parser shared by kubectl and docker.
// Supports --name=value, --name value, -x value, -xvalue, bool flags,
// repeated flags, and `--` to stop flag parsing.

export type FlagType = 'bool' | 'string' | 'int' | 'stringArray';

export interface FlagSpec {
  name: string;
  short?: string;
  type: FlagType;
  /** Flag exists in the real tool but the simulator ignores/doesn't support it. */
  unsupported?: boolean;
}

export type FlagValues = Record<string, string | boolean | number | string[] | undefined>;

export type ParseResult =
  | { ok: true; flags: FlagValues; args: string[]; afterDashDash: string[]; seenUnsupported: string[] }
  | {
      ok: false;
      error:
        | { kind: 'unknown'; flag: string }
        | { kind: 'missingValue'; flag: string }
        | { kind: 'badInt'; flag: string; value: string };
    };

export function parseFlags(words: string[], specs: FlagSpec[]): ParseResult {
  const byName = new Map(specs.map((s) => [s.name, s]));
  const byShort = new Map(specs.filter((s) => s.short).map((s) => [s.short!, s]));
  const flags: FlagValues = {};
  const args: string[] = [];
  const seenUnsupported: string[] = [];
  let afterDashDash: string[] = [];

  const set = (spec: FlagSpec, raw: string | undefined, display: string): ParseResult | undefined => {
    if (spec.unsupported) seenUnsupported.push(display);
    switch (spec.type) {
      case 'bool':
        flags[spec.name] = raw === undefined ? true : raw !== 'false';
        return;
      case 'int': {
        if (raw === undefined) return { ok: false, error: { kind: 'missingValue', flag: display } };
        const n = Number(raw);
        if (!Number.isInteger(n)) return { ok: false, error: { kind: 'badInt', flag: display, value: raw } };
        flags[spec.name] = n;
        return;
      }
      case 'string':
        if (raw === undefined) return { ok: false, error: { kind: 'missingValue', flag: display } };
        flags[spec.name] = raw;
        return;
      case 'stringArray': {
        if (raw === undefined) return { ok: false, error: { kind: 'missingValue', flag: display } };
        const prev = (flags[spec.name] as string[] | undefined) ?? [];
        flags[spec.name] = [...prev, raw];
        return;
      }
    }
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (w === '--') {
      afterDashDash = words.slice(i + 1);
      break;
    }
    if (w.startsWith('--') && w.length > 2) {
      const eq = w.indexOf('=');
      const name = eq >= 0 ? w.slice(2, eq) : w.slice(2);
      const spec = byName.get(name);
      if (!spec) return { ok: false, error: { kind: 'unknown', flag: `--${name}` } };
      let raw: string | undefined = eq >= 0 ? w.slice(eq + 1) : undefined;
      if (raw === undefined && spec.type !== 'bool') {
        raw = words[i + 1];
        if (raw !== undefined) i++;
      }
      const err = set(spec, raw, `--${name}`);
      if (err) return err;
      continue;
    }
    if (w.startsWith('-') && w.length > 1 && w !== '-') {
      // Short flags; possibly combined bools (-it) or attached value (-owide, -o=wide).
      let j = 1;
      while (j < w.length) {
        const ch = w[j]!;
        const spec = byShort.get(ch);
        if (!spec) return { ok: false, error: { kind: 'unknown', flag: `-${ch}` } };
        if (spec.type === 'bool') {
          const err = set(spec, undefined, `-${ch}`);
          if (err) return err;
          j++;
          continue;
        }
        let raw: string | undefined = w.slice(j + 1);
        if (raw.startsWith('=')) raw = raw.slice(1);
        if (raw === '') {
          raw = words[i + 1];
          if (raw !== undefined) i++;
        }
        const err = set(spec, raw, `-${ch}`);
        if (err) return err;
        break;
      }
      continue;
    }
    args.push(w);
  }
  return { ok: true, flags, args, afterDashDash, seenUnsupported };
}

export function str(flags: FlagValues, name: string): string | undefined {
  const v = flags[name];
  return typeof v === 'string' ? v : undefined;
}

export function bool(flags: FlagValues, name: string): boolean {
  return flags[name] === true;
}

export function int(flags: FlagValues, name: string): number | undefined {
  const v = flags[name];
  return typeof v === 'number' ? v : undefined;
}

export function arr(flags: FlagValues, name: string): string[] {
  const v = flags[name];
  return Array.isArray(v) ? v : [];
}
