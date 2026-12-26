import { expect, test } from 'vitest';
import { formatTable } from './table';

test('pads columns like kubectl', () => {
  expect(
    formatTable([
      ['NAME', 'READY', 'STATUS'],
      ['hello-run', '1/1', 'Running'],
    ]),
  ).toEqual(['NAME        READY   STATUS', 'hello-run   1/1     Running']);
});

test('right-aligns selected columns', () => {
  expect(
    formatTable(
      [
        ['IMAGE', 'SIZE', 'X'],
        ['a', '6.14MB', ''],
        ['b', '242MB', ''],
      ],
      { alignRight: [1] },
    ),
  ).toEqual(['IMAGE     SIZE   X', 'a       6.14MB   ', 'b        242MB   ']);
});
