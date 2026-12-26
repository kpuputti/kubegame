// Size formatting as Docker prints it: go-units HumanSizeWithPrecision with
// decimal units. `docker images`/`history` use 3 significant digits
// ("12.3kB", "2.73MB", "161MB"); BuildKit transfer sizes use 4 ("1.234kB").

const UNITS = ['B', 'kB', 'MB', 'GB', 'TB', 'PB'];

/** Go's `%.<p>g` for a non-negative number. */
function goG(n: number, precision: number): string {
  if (n === 0) return '0';
  const rounded = Number(n.toPrecision(precision));
  if (Math.floor(Math.log10(rounded)) >= precision) {
    // Go switches to exponent form when the exponent reaches the precision.
    const [mant, e] = rounded.toExponential(precision - 1).split('e') as [string, string];
    const m = mant.includes('.') ? mant.replace(/\.?0+$/, '') : mant;
    const ev = Number(e);
    return `${m}e${ev < 0 ? '-' : '+'}${String(Math.abs(ev)).padStart(2, '0')}`;
  }
  return String(rounded);
}

export function humanSize(bytes: number, precision = 3): string {
  let size = Math.max(0, bytes);
  let i = 0;
  while (size >= 1000 && i < UNITS.length - 1) {
    size /= 1000;
    i++;
  }
  return `${goG(size, precision)}${UNITS[i]}`;
}

/** Bytes as BuildKit prints transfer sizes: "188B", "1.234kB". */
export function buildkitSize(bytes: number): string {
  return humanSize(bytes, 4);
}
