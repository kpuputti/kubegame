import { DEFAULT_RULES, normalize, parseFixture, RULES, tableCells } from './normalize';

describe('normalize', () => {
  it('replaces values that differ between runs', () => {
    expect(normalize('sha256:' + 'a1'.repeat(32))).toBe('<id>');
    expect(normalize('2f812dc0be14   2 minutes ago')).toBe('<id>   <age> ago');
    expect(normalize('2026-03-02T09:00:01.123456Z ready')).toBe('<time> ready');
    expect(normalize('2026/03/02 09:00:00 [notice]')).toBe('<time> [notice]');
    expect(normalize('172.17.0.1 - - [02/Mar/2026:09:00:05 +0000]')).toBe('<ip> - - [<time>]');
    expect(normalize('#8 0.288 added 65 packages')).toBe('#8 <t> added 65 packages');
    expect(normalize('#8 DONE 1.2s  159ms')).toBe('#8 DONE <t>  <t>');
    expect(normalize('12.3kB 2.73MB 188B')).toBe('<size> <size> <size>');
    expect(normalize('pod-1   5m3s')).toBe('pod-1   <age>');
    expect(normalize('building with "desktop-linux" instance')).toBe('building with "<builder>" instance');
    expect(normalize('docker:desktop-linux')).toBe('docker:<builder>');
    expect(normalize('trailing   \n\n')).toBe('trailing');
    expect(normalize('3f0e1c2a-1b2c-4d5e-8f90-123456789abc')).toBe('<uid>');
  });

  it('takes a custom rule list', () => {
    expect(normalize('10.0.0.1 2s', [RULES.ipv4])).toBe('<ip> 2s');
    expect(DEFAULT_RULES.length).toBe(Object.keys(RULES).length);
  });

  it('splits tables by header columns', () => {
    expect(tableCells('NAME   READY   AGE\nweb    1/1     5s\n\n')).toEqual([
      ['NAME', 'READY', 'AGE'],
      ['web', '1/1', '5s'],
    ]);
    expect(tableCells('')).toEqual([]);
  });

  it('parses fixture files', () => {
    const blocks = parseFixture(
      '# header\n$ docker ps\nCONTAINER ID\n[exit 0]\n# a note\n\n$ docker nope\nerr\n[exit 1]\n',
    );
    expect(blocks).toEqual([
      { command: 'docker ps', output: 'CONTAINER ID', exitCode: 0, notes: ['a note'] },
      { command: 'docker nope', output: 'err', exitCode: 1, notes: [] },
    ]);
  });
});
