// Colour contrast of the theme tokens (WCAG 2.2 relative luminance).
// Text colours need 4.5:1 on every surface they sit on; status colours are
// also used as text (badges, terminal errors), so they need 4.5:1 too, on the
// plain surfaces and on their own tinted badge background.

import { describe, expect, it } from 'vitest';
import tokensCss from './tokens.css?raw';

type Rgb = [number, number, number];

function token(name: string): string {
  const m = new RegExp(`--${name}:\\s*([^;]+);`).exec(tokensCss);
  if (!m?.[1]) throw new Error(`token --${name} not found`);
  return m[1].trim();
}

function hex(value: string): Rgb {
  const m = /^#([0-9a-f]{6})$/i.exec(value);
  if (!m?.[1]) throw new Error(`not a 6-digit hex colour: ${value}`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** `rgb(r g b / a%)` composited over `under`. */
function tint(value: string, under: Rgb): Rgb {
  const m = /^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/.exec(value);
  if (!m) throw new Error(`not an rgb()/alpha colour: ${value}`);
  const a = Number(m[4]) / 100;
  const top = [Number(m[1]), Number(m[2]), Number(m[3])];
  return under.map((u, i) => top[i]! * a + u * (1 - a)) as Rgb;
}

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = ['bg-0', 'bg-1', 'bg-2', 'bg-3'];
const TEXT = ['text', 'text-dim', 'text-faint', 'accent', 'accent-strong', 'accent-2'];
const STATUS = ['ok', 'warn', 'err', 'info', 'muted'];

describe('theme colour contrast', () => {
  for (const fg of [...TEXT, ...STATUS]) {
    for (const bg of SURFACES) {
      it(`--${fg} on --${bg} is at least 4.5:1`, () => {
        expect(contrast(hex(token(fg)), hex(token(bg)))).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  for (const status of STATUS) {
    for (const bg of SURFACES) {
      it(`--${status} on its badge tint over --${bg} is at least 4.5:1`, () => {
        const under = hex(token(bg));
        const badge = tint(token(`${status}-bg`), under);
        expect(contrast(hex(token(status)), badge)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('status colours are told apart from each other by more than hue alone on the diagram', () => {
    // Pod chips also carry a status word, so colour is never the only signal;
    // still, ok and err must not be near-identical in lightness.
    expect(Math.abs(luminance(hex(token('ok'))) - luminance(hex(token('err'))))).toBeGreaterThan(0.1);
  });
});
