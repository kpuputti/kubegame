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

it('applying a manifest to a Pod made with kubectl run warns about the missing annotation, keeps run= and adds the new label', () => {
  let s = createState({ seed: 'apply-test', files: {} });
  s = runKubectl(s, ['run', 'web-1', '--image=nginx:1.27']).state;
  s = {
    ...s,
    files: {
      'p.yaml':
        'apiVersion: v1\nkind: Pod\nmetadata:\n  name: web-1\n  labels:\n    app: sprout-web\nspec:\n  containers:\n    - name: web-1\n      image: nginx:1.27\n',
    },
  };
  const r = runKubectl(s, ['apply', '-f', 'p.yaml']);
  expect(text(r)).toBe(
    'Warning: resource pods/web-1 is missing the kubectl.kubernetes.io/last-applied-configuration annotation which is required by kubectl apply. kubectl apply should only be used on resources created declaratively by either kubectl create --save-config or kubectl apply. The missing annotation will be patched automatically.\npod/web-1 configured',
  );
  expect(text(runKubectl(r.state, ['apply', '-f', 'p.yaml']))).toBe('pod/web-1 unchanged');
  expect(text(runKubectl(r.state, ['get', 'pod', 'web-1', '--show-labels']))).toMatch(
    /app=sprout-web,run=web-1/,
  );
});

it('a selector with the same key twice matches nothing; an empty in () is accepted', () => {
  expect(text(runKubectl(twoPods(), ['get', 'pods', '-l', 'app=web,app=debug']))).toBe(
    'No resources found in default namespace.',
  );
  expect(runKubectl(twoPods(), ['get', 'pods', '-l', 'app in ()']).exitCode).toBe(0);
});
