// Placeholder expansion for program log lines and responses:
//   $NAME, ${NAME}, ${NAME:-default} (default used when unset or empty;
//   defaults may contain placeholders themselves).

export type Vars = Record<string, string | undefined>;

export function expandTemplate(template: string, vars: Vars): string {
  return expandFrom(template, 0, vars, false).text;
}

function expandFrom(s: string, start: number, vars: Vars, inBrace: boolean): { text: string; end: number } {
  let out = '';
  let i = start;
  while (i < s.length) {
    const ch = s[i]!;
    if (inBrace && ch === '}') return { text: out, end: i + 1 };
    if (ch === '$' && s[i + 1] === '{') {
      const nameMatch = /^\w+/.exec(s.slice(i + 2));
      if (!nameMatch) {
        out += ch;
        i++;
        continue;
      }
      const name = nameMatch[0];
      let j = i + 2 + name.length;
      const value = vars[name];
      if (s.startsWith(':-', j)) {
        const def = expandFrom(s, j + 2, vars, true);
        out += value === undefined || value === '' ? def.text : value;
        i = def.end;
        continue;
      }
      if (s[j] === '}') j++;
      out += value ?? '';
      i = j;
      continue;
    }
    if (ch === '$') {
      const nameMatch = /^[A-Za-z_]\w*/.exec(s.slice(i + 1));
      if (nameMatch) {
        out += vars[nameMatch[0]] ?? '';
        i += 1 + nameMatch[0].length;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return { text: out, end: i };
}

/** "KEY=value" list → map (later entries win, like Docker's env merging). */
export function envToVars(env: string[]): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const e of env) {
    const eq = e.indexOf('=');
    if (eq > 0) vars[e.slice(0, eq)] = e.slice(eq + 1);
  }
  return vars;
}

/** Merge "KEY=value" lists: later keys replace earlier ones, order of first appearance kept. */
export function mergeEnv(base: string[], extra: string[]): string[] {
  const out = [...base];
  for (const e of extra) {
    const key = e.split('=')[0];
    const idx = out.findIndex((x) => x.split('=')[0] === key);
    if (idx >= 0) out[idx] = e;
    else out.push(e);
  }
  return out;
}
