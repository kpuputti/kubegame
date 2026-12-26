import { expect, it } from 'vitest';
import { buildTranscript, editLabel, formatDuration, waitLabel } from './transcript';

it('records each command with the simulator output, and lets time pass on @wait', () => {
  const entries = buildTranscript(['kubectl run hello --image=nginx:1.27', '@wait 30', 'kubectl get pods']);
  expect(entries[0]).toEqual({
    kind: 'command',
    command: 'kubectl run hello --image=nginx:1.27',
    output: 'pod/hello created',
    exitCode: 0,
  });
  expect(entries[1]).toEqual({ kind: 'wait', seconds: 30 });
  const get = entries[2];
  expect(get?.kind === 'command' && get.output).toMatch(
    /^NAME\s+READY\s+STATUS\s+RESTARTS\s+AGE\nhello\s+1\/1\s+Running\s+0\s+30s/,
  );
});

it('keeps failing commands with their exit code', () => {
  const [e] = buildTranscript(['kubectl get pod nope']);
  expect(e).toMatchObject({ kind: 'command', exitCode: 1 });
  expect(e?.kind === 'command' && e.output).toMatch(/NotFound/);
});

it('labels waits in minutes and seconds', () => {
  expect(waitLabel(30)).toBe('30 seconds later');
  expect(waitLabel(60)).toBe('1 minute later');
  expect(waitLabel(260)).toBe('4 minutes 20 seconds later');
  expect(formatDuration(300)).toBe('5 minutes');
  expect(formatDuration(1)).toBe('1 second');
});

it('edits a working-directory file on @edit, so the next apply sees the change', () => {
  const files = {
    'hello.yaml':
      'apiVersion: v1\nkind: Pod\nmetadata:\n  name: hello\nspec:\n  containers:\n    - name: hello\n      image: nginx:1.27\n',
  };
  const entries = buildTranscript(
    [
      'kubectl apply -f hello.yaml',
      '@edit hello.yaml nginx:1.27 -> nginx:1.28',
      'kubectl apply -f hello.yaml',
    ],
    { files },
  );
  expect(entries[1]).toEqual({ kind: 'edit', file: 'hello.yaml', from: 'nginx:1.27', to: 'nginx:1.28' });
  expect(entries[2]).toMatchObject({ kind: 'command', output: 'pod/hello configured', exitCode: 0 });
  expect(editLabel({ file: 'hello.yaml', from: 'nginx:1.27', to: 'nginx:1.28' })).toBe(
    'edit hello.yaml: nginx:1.27 → nginx:1.28',
  );
});

it('refuses an @edit whose old text is not in the file', () => {
  expect(() => buildTranscript(['@edit hello.yaml a -> b'], { files: { 'hello.yaml': 'x' } })).toThrow(
    /@edit/,
  );
});
