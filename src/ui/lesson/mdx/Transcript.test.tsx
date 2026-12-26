// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Transcript } from './Transcript';

afterEach(cleanup);

test('shows commands with simulator output, waits, files and highlighted lines', () => {
  render(
    <Transcript
      files={{
        'hello.yaml':
          'apiVersion: v1\nkind: Pod\nmetadata:\n  name: hello\nspec:\n  containers:\n    - name: hello\n      image: nginx:1.27\n',
      }}
      lines={['kubectl apply -f hello.yaml', '@wait 20', 'kubectl get pods']}
      highlight={['Running']}
      caption="Applying a manifest"
    />,
  );
  const session = screen.getByRole('group', { name: 'Applying a manifest' });
  expect(session.textContent).toContain('pod/hello created');
  expect(session.textContent).toContain('20 seconds later');
  expect(screen.getByLabelText('File hello.yaml').textContent).toContain('image: nginx:1.27');
  const marks = session.querySelectorAll('mark');
  expect(marks).toHaveLength(1);
  expect(marks[0]!.textContent).toMatch(/^hello\s+1\/1\s+Running/);
});

test('shows an @edit as a note between commands', () => {
  render(
    <Transcript
      files={{
        'hello.yaml':
          'apiVersion: v1\nkind: Pod\nmetadata:\n  name: hello\nspec:\n  containers:\n    - name: hello\n      image: nginx:1.27\n',
      }}
      lines={[
        'kubectl apply -f hello.yaml',
        '@edit hello.yaml nginx:1.27 -> nginx:1.28',
        'kubectl apply -f hello.yaml',
      ]}
      caption="Changing the image"
    />,
  );
  const session = screen.getByRole('group', { name: 'Changing the image' });
  expect(session.textContent).toContain('edit hello.yaml: nginx:1.27 → nginx:1.28');
  expect(session.textContent).toContain('pod/hello configured');
});

test('showFiles={false} hides the file card but still uses the file, and node faults show as notes', () => {
  render(
    <Transcript
      files={{
        'hello.yaml':
          'apiVersion: v1\nkind: Pod\nmetadata:\n  name: hello\nspec:\n  containers:\n    - name: hello\n      image: nginx:1.27\n',
      }}
      showFiles={false}
      lines={['kubectl apply -f hello.yaml', '@node-down node-2']}
      caption="Hidden file"
    />,
  );
  expect(screen.queryByLabelText('File hello.yaml')).toBeNull();
  const session = screen.getByRole('group', { name: 'Hidden file' });
  expect(session.textContent).toContain('pod/hello created');
  expect(session.textContent).toContain('node-2 loses power');
});
