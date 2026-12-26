// Column tables like Go's text/tabwriter as configured by kubectl and docker:
// cells left-aligned, columns padded to the widest cell plus `padding`
// spaces, last column not padded.

export interface TableOptions {
  padding?: number;
  /** Column indexes to right-align (docker's size columns). */
  alignRight?: number[];
}

export function formatTable(rows: string[][], options: TableOptions = {}): string[] {
  const padding = options.padding ?? 3;
  const right = new Set(options.alignRight ?? []);
  const widths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, i) => {
      widths[i] = Math.max(widths[i] ?? 0, cell.length);
    });
  }
  return rows.map((row) =>
    row
      .map((cell, i) => {
        const last = i === row.length - 1;
        if (right.has(i)) return cell.padStart(widths[i]!) + (last ? '' : ' '.repeat(padding));
        return last ? cell : cell.padEnd(widths[i]! + padding);
      })
      .join(''),
  );
}
