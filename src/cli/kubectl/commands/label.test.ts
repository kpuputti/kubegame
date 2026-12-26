import { expect, it } from 'vitest';
import { createState } from '../../../sim/state';
import type { SimState } from '../../../sim/types';
import { runKubectl } from '../index';

// Expected output is from a real cluster: fixtures/real/notes/labels-and-owners.txt.

const text = (r: ReturnType<typeof runKubectl>) => r.output.map((o) => o.text).join('\n');

function twoPods(): SimState {
  let s = createState({ seed: 'label-test' });
  s = runKubectl(s, ['run', 't', '--image=nginx:1.27']).state;
  return runKubectl(s, ['run', 't2', '--image=nginx:1.27', '--labels=app=x']).state;
}

it('removing a label the Pod does not have says so and changes nothing (exit 0)', () => {
  const r = runKubectl(twoPods(), ['label', 'pod', 't', 'nope-']);
  expect(r.exitCode).toBe(0);
  expect(text(r)).toBe('label "nope" not found.\npod/t not labeled');
});

it('removing a label prints unlabeled, with or without --overwrite', () => {
  expect(text(runKubectl(twoPods(), ['label', 'pod', 't', 'run-', '--overwrite']))).toBe('pod/t unlabeled');
  expect(text(runKubectl(twoPods(), ['label', 'pod', 't2', 'app-']))).toBe('pod/t2 unlabeled');
});

it('kubectl rejects an invalid label value before sending it', () => {
  const r = runKubectl(twoPods(), ['label', 'pod', 't', 'app=-bad']);
  expect(r.exitCode).toBe(1);
  expect(text(r)).toMatch(/^error: invalid label value: "app=-bad": a valid label must be an empty string/);
});

it('the API server rejects a malformed label selector', () => {
  const r = runKubectl(twoPods(), ['get', 'pods', '-l', 'app in x']);
  expect(r.exitCode).toBe(1);
  expect(text(r)).toBe(
    `Error from server (BadRequest): Unable to find "/v1, Resource=pods" that match label selector "app in x", field selector "": unable to parse requirement: found 'x' expected: '('`,
  );
});

it('a selector with the same key twice matches nothing; an empty in () is accepted', () => {
  expect(text(runKubectl(twoPods(), ['get', 'pods', '-l', 'app=web,app=debug']))).toBe(
    'No resources found in default namespace.',
  );
  expect(runKubectl(twoPods(), ['get', 'pods', '-l', 'app in ()']).exitCode).toBe(0);
});
