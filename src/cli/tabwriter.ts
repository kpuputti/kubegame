// A port of Go's text/tabwriter (left-aligned cells, no flags), which is
// what kubectl uses to lay out `get` tables and `describe` output.
//
// Text is split into lines and cells at '\t'. A column block is a run of
// consecutive lines that all have a tab-terminated cell in that column; each
// block is padded to its widest cell plus `padding`, at least `minWidth`.
// The last cell of a line (text after its last tab) is never padded.

export interface TabwriterOptions {
  minWidth: number;
  padding: number;
}

/** kubectl get tables: printers.GetNewTabWriter (minwidth 6, padding 3). */
export const GET_TABLE: TabwriterOptions = { minWidth: 6, padding: 3 };
/** kubectl describe: tabwriter.NewWriter(out, 0, 8, 2, ' ', 0). */
export const DESCRIBE: TabwriterOptions = { minWidth: 0, padding: 2 };

function width(s: string): number {
  return [...s].length;
}

export function tabwrite(text: string, opts: TabwriterOptions): string {
  const trailingNewline = text.endsWith('\n');
  const rawLines = (trailingNewline ? text.slice(0, -1) : text).split('\n');
  const lines = rawLines.map((l) => l.split('\t'));
  const out: string[] = new Array<string>(lines.length);
  const widths: number[] = [];

  const writeLines = (line0: number, line1: number) => {
    for (let i = line0; i < line1; i++) {
      const cells = lines[i]!;
      let s = '';
      cells.forEach((c, j) => {
        s += c;
        if (j < cells.length - 1 && j < widths.length) s += ' '.repeat(Math.max(0, widths[j]! - width(c)));
      });
      out[i] = s;
    }
  };

  const format = (line0: number, line1: number) => {
    const column = widths.length;
    for (let cur = line0; cur < line1; cur++) {
      if (column >= lines[cur]!.length - 1) continue;
      // This line has a cell in `column`: it starts a block.
      writeLines(line0, cur);
      line0 = cur;
      let w = opts.minWidth;
      for (; cur < line1; cur++) {
        const cells = lines[cur]!;
        if (column >= cells.length - 1) break;
        w = Math.max(w, width(cells[column]!) + opts.padding);
      }
      widths.push(w);
      format(line0, cur);
      widths.pop();
      line0 = cur;
      cur--; // the for-loop increment moves back to `cur`
    }
    writeLines(line0, line1);
  };

  format(0, lines.length);
  return out.join('\n') + (trailingNewline ? '\n' : '');
}

/** Rows of cells → kubectl-style table lines. */
export function table(rows: string[][], opts: TabwriterOptions = GET_TABLE): string {
  return tabwrite(rows.map((r) => r.join('\t')).join('\n'), opts);
}
