// Read a component's props from lesson.mdx source (test and review tooling
// only): `name="text"`, `name={literal}` and bare `name` (true). Literals are
// arrays, objects, strings, numbers and booleans, evaluated as JavaScript.

/** Evaluate a JS literal from lesson.mdx props. Test-only. */
function literal(code: string): unknown {
  return new Function(`return (${code});`)();
}

/** Skip a quoted string starting at `i`; returns the index after its closing quote. */
function skipString(src: string, i: number): number {
  const quote = src[i];
  for (let j = i + 1; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === quote) return j + 1;
  }
  throw new Error(`unterminated string in props: ${src.slice(i, i + 40)}`);
}

export function parseJsxProps(src: string): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  let i = 0;
  while (i < src.length) {
    const m = /[A-Za-z_][\w-]*/y;
    m.lastIndex = i;
    const name = m.exec(src);
    if (!name) {
      i++;
      continue;
    }
    i = m.lastIndex;
    if (src[i] !== '=') {
      props[name[0]] = true;
      continue;
    }
    i++;
    if (src[i] === '"' || src[i] === "'") {
      const end = skipString(src, i);
      props[name[0]] = src.slice(i + 1, end - 1);
      i = end;
      continue;
    }
    if (src[i] !== '{') throw new Error(`unexpected prop value for ${name[0]}`);
    let depth = 0;
    let j = i;
    for (; j < src.length; j++) {
      const c = src[j]!;
      if (c === '"' || c === "'" || c === '`') {
        j = skipString(src, j) - 1;
      } else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) break;
    }
    props[name[0]] = literal(src.slice(i + 1, j));
    i = j + 1;
  }
  return props;
}

/** Every `<Name ... />` in the source, with its parsed props. */
export function findComponents(source: string, name: string): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = [];
  const open = new RegExp(`<${name}\\b`, 'g');
  for (const m of source.matchAll(open)) {
    let i = m.index + m[0].length;
    const start = i;
    for (; i < source.length; i++) {
      const c = source[i]!;
      if (c === '"' || c === "'" || c === '`') i = skipString(source, i) - 1;
      else if (c === '{') {
        let depth = 0;
        for (; i < source.length; i++) {
          const d = source[i]!;
          if (d === '"' || d === "'" || d === '`') i = skipString(source, i) - 1;
          else if (d === '{') depth++;
          else if (d === '}' && --depth === 0) break;
        }
      } else if (c === '/' && source[i + 1] === '>') break;
    }
    found.push(parseJsxProps(source.slice(start, i)));
  }
  return found;
}
