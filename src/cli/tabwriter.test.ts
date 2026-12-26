import { DESCRIBE, GET_TABLE, table, tabwrite } from './tabwriter';

describe('tabwrite', () => {
  it('pads get tables to the widest cell plus 3, last column unpadded', () => {
    const out = table([
      ['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE'],
      ['hello-run', '1/1', 'Running', '0', '12s'],
      ['once', '0/1', 'Completed', '0', '12s'],
    ]);
    expect(out.split('\n')).toEqual([
      'NAME        READY   STATUS      RESTARTS   AGE',
      'hello-run   1/1     Running     0          12s',
      'once        0/1     Completed   0          12s',
    ]);
  });

  it('applies the minimum width', () => {
    expect(table([['IP', 'X']], GET_TABLE)).toBe('IP    X');
  });

  it('aligns describe blocks separately, broken by lines without tabs', () => {
    const text = [
      'Name:\thello',
      'Service Account:\tdefault',
      'IPs:',
      '  IP:\t10.244.2.2',
      'Containers:',
      '  web:',
      '    Image:\tnginx',
      '    Restart Count:\t0',
      'Tolerations:\ta',
      '\tb',
    ].join('\n');
    expect(tabwrite(text, DESCRIBE).split('\n')).toEqual([
      'Name:             hello',
      'Service Account:  default',
      'IPs:',
      '  IP:  10.244.2.2',
      'Containers:',
      '  web:',
      '    Image:          nginx',
      '    Restart Count:  0',
      'Tolerations:        a',
      '                    b',
    ]);
  });

  it('handles nested column blocks (events table under a section)', () => {
    const text = ['Events:', '  Type\tReason\tAge', '  ----\t------\t----', '  Normal\tScheduled\t13s'].join(
      '\n',
    );
    expect(tabwrite(text, DESCRIBE).split('\n')).toEqual([
      'Events:',
      '  Type    Reason     Age',
      '  ----    ------     ----',
      '  Normal  Scheduled  13s',
    ]);
  });

  it('keeps a trailing newline', () => {
    expect(tabwrite('a\tb\n', DESCRIBE)).toBe('a  b\n');
  });
});
