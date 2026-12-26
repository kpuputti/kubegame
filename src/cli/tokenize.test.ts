import { expect, test } from 'vitest';
import { parseFlags } from './flags';
import { tokenize } from './tokenize';

test('tokenizes quotes and escapes', () => {
  expect(tokenize(`kubectl run x --image=nginx -- sh -c 'echo "hi"; exit 1'`)).toEqual({
    ok: true,
    words: ['kubectl', 'run', 'x', '--image=nginx', '--', 'sh', '-c', 'echo "hi"; exit 1'],
  });
  expect(tokenize(`a "b \\" c" d\\ e`)).toEqual({ ok: true, words: ['a', 'b " c', 'd e'] });
  expect(tokenize(`echo ""`)).toEqual({ ok: true, words: ['echo', ''] });
});

test('reports unterminated quotes', () => {
  expect(tokenize(`echo "oops`).ok).toBe(false);
});

test('parses flags in all styles', () => {
  const specs = [
    { name: 'output', short: 'o', type: 'string' as const },
    { name: 'replicas', type: 'int' as const },
    { name: 'detach', short: 'd', type: 'bool' as const },
    { name: 'interactive', short: 'i', type: 'bool' as const },
    { name: 'env', short: 'e', type: 'stringArray' as const },
  ];
  const r = parseFlags(
    ['get', '-owide', 'pods', '--replicas', '3', '-di', '-e', 'A=1', '--env=B=2', '--', 'x', '-y'],
    specs,
  );
  expect(r).toEqual({
    ok: true,
    flags: { output: 'wide', replicas: 3, detach: true, interactive: true, env: ['A=1', 'B=2'] },
    args: ['get', 'pods'],
    afterDashDash: ['x', '-y'],
    seenUnsupported: [],
  });
  expect(parseFlags(['--colour=always'], specs)).toEqual({
    ok: false,
    error: { kind: 'unknown', flag: '--colour' },
  });
  expect(parseFlags(['--replicas=abc'], specs)).toEqual({
    ok: false,
    error: { kind: 'badInt', flag: '--replicas', value: 'abc' },
  });
});
