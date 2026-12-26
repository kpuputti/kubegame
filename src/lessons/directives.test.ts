import { describe, expect, it } from 'vitest';
import { isTerminating } from '../sim/kinds/pod';
import { listObjects } from '../sim/store';
import { applyNodeFault, faultLabel, parseDirective } from './directives';
import { runLines } from './scenario';
import { buildTranscript, startState } from './transcript';

const DEPLOY = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 3
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: web
          image: nginx:1.27
`;

describe('directives', () => {
  it('parses every directive and leaves commands alone', () => {
    expect(parseDirective('kubectl get pods')).toBeUndefined();
    expect(parseDirective('@wait 30')).toEqual({ kind: 'wait', seconds: 30 });
    expect(parseDirective('@edit a.yaml 1 -> 2')).toEqual({
      kind: 'edit',
      file: 'a.yaml',
      from: '1',
      to: '2',
    });
    expect(parseDirective('@write a.yaml')).toEqual({ kind: 'write', path: 'a.yaml' });
    expect(parseDirective('@node-down node-2')).toEqual({ kind: 'node-down', node: 'node-2' });
    expect(parseDirective(' @node-up node-2 ')).toEqual({ kind: 'node-up', node: 'node-2' });
    expect(() => parseDirective('@explode')).toThrow(/Unknown directive/);
  });

  it('node faults flip the node and refuse no-ops', () => {
    const s = startState({});
    const down = applyNodeFault(s, { kind: 'node-down', node: 'node-2' });
    expect(down.nodeRuntime['node-2']?.up).toBe(false);
    expect(s.nodeRuntime['node-2']?.up).toBe(true);
    expect(() => applyNodeFault(down, { kind: 'node-down', node: 'node-2' })).toThrow(/already down/);
    expect(() => applyNodeFault(s, { kind: 'node-down', node: 'node-9' })).toThrow(/no such node/);
    expect(applyNodeFault(down, { kind: 'node-up', node: 'node-2' }).nodeRuntime['node-2']?.up).toBe(true);
    expect(faultLabel({ kind: 'node-down', node: 'node-2' })).toBe('node-2 loses power');
  });

  it('transcripts show faults, and the Deployment replaces pods from a dead node', () => {
    const entries = buildTranscript(
      ['kubectl apply -f web.yaml', '@wait 10', '@node-down node-2', '@wait 400'],
      {
        files: { 'web.yaml': DEPLOY },
      },
    );
    expect(entries.map((e) => e.kind)).toEqual(['command', 'wait', 'fault', 'wait']);
    expect(entries[2]).toEqual({ kind: 'fault', label: 'node-2 loses power' });
  });

  it('runLines applies faults: after the eviction timeout, three pods run on the nodes that are up', () => {
    const start = startState({ files: { 'web.yaml': DEPLOY } });
    const { state, failures } = runLines(start, [
      'kubectl apply -f web.yaml',
      '@wait 10',
      '@node-down node-2',
      '@wait 400',
    ]);
    expect(failures).toEqual([]);
    const live = listObjects(state, 'Pod').filter((p) => !isTerminating(p));
    expect(live).toHaveLength(3);
    expect(live.every((p) => p.spec.nodeName !== 'node-2' && p.status.phase === 'Running')).toBe(true);
  });
});
