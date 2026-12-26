import { describe, expect, it } from 'vitest';
import { runCommand } from '../../cli/run';
import { killNode } from '../../sim/faults';
import { createState } from '../../sim/state';
import { advance } from '../../sim/tick';
import type { SimState } from '../../sim/types';
import { layoutCluster, podTone } from './layout';

const POD_W = 128;
const POD_H = 40;

function run(state: SimState, ...lines: string[]): SimState {
  let s = state;
  for (const line of lines) {
    const r = runCommand(line, { state: s });
    expect(r.exitCode, `${line}\n${r.output.map((o) => o.text).join('')}`).toBe(0);
    s = r.state;
  }
  return s;
}

describe('layoutCluster', () => {
  it('gives a NodePort Service its node port on a line of its own', () => {
    const s = run(
      createState(),
      'kubectl create deployment web --image=nginx:1.27',
      'kubectl expose deployment web --port=80',
      'kubectl expose deployment web --port=80 --type=NodePort --name=web-public',
    );
    const model = layoutCluster(s);
    const web = model.services.find((v) => v.name === 'web')!;
    const pub = model.services.find((v) => v.name === 'web-public')!;
    expect(web).toMatchObject({ ports: '80', nodePorts: '' });
    expect(pub.ports).toBe('80');
    expect(pub.nodePorts).toMatch(/^3\d{4}$/);
    expect(pub.h).toBeGreaterThan(web.h);
    // Nodes start below the taller box.
    expect(model.nodes[0]!.y).toBeGreaterThan(pub.y + pub.h);
  });

  it('lays out an empty cluster', () => {
    const model = layoutCluster(createState());
    expect(model.nodes.map((n) => n.name)).toEqual(['node-1', 'node-2', 'node-3']);
    expect(model.nodes.every((n) => n.ready && n.powered)).toBe(true);
    expect(model.pods).toEqual([]);
    expect(model.pending).toBeUndefined();
  });

  it('keeps 30 pods inside their node without overlapping', () => {
    let s = run(createState({ seed: 3 }), 'kubectl create deployment web --image=nginx:1.27 --replicas=30');
    s = advance(s, 30).state;
    const model = layoutCluster(s);
    expect(model.pods).toHaveLength(30);
    const nodes = new Map(model.nodes.map((n) => [n.name, n]));
    for (const p of model.pods) {
      const n = nodes.get(p.nodeName!)!;
      expect(p.x).toBeGreaterThanOrEqual(n.x);
      expect(p.y).toBeGreaterThanOrEqual(n.y);
      expect(p.x + POD_W).toBeLessThanOrEqual(n.x + n.w);
      expect(p.y + POD_H).toBeLessThanOrEqual(n.y + n.h);
    }
    for (let i = 0; i < model.pods.length; i++) {
      for (let j = i + 1; j < model.pods.length; j++) {
        const a = model.pods[i]!;
        const b = model.pods[j]!;
        const overlap = a.x < b.x + POD_W && b.x < a.x + POD_W && a.y < b.y + POD_H && b.y < a.y + POD_H;
        expect(overlap, `${a.name} / ${b.name}`).toBe(false);
      }
    }
    expect(model.owners.find((o) => o.kind === 'Deployment')).toMatchObject({ desired: 30, ready: 30 });
  });

  it('puts unscheduled pods in the waiting lane', () => {
    const base = createState();
    const manifest = [
      'apiVersion: v1',
      'kind: Pod',
      'metadata:',
      '  name: lonely',
      'spec:',
      '  nodeSelector:',
      '    disktype: ssd',
      '  containers:',
      '    - name: web',
      '      image: nginx:1.27',
    ].join('\n');
    const s = run(
      { ...base, files: { ...base.files, 'lonely.yaml': manifest } },
      'kubectl apply -f lonely.yaml',
    );
    const model = layoutCluster(advance(s, 2).state);
    expect(model.pending).toBeDefined();
    const pod = model.pods.find((p) => p.name === 'lonely')!;
    expect(pod.nodeName).toBeUndefined();
    expect(pod.y).toBeGreaterThanOrEqual(model.pending!.y);
  });

  it('shows a killed node as powered off before the API notices', () => {
    const s = structuredClone(createState());
    killNode(s, 'node-2');
    const node = layoutCluster(s).nodes.find((n) => n.name === 'node-2')!;
    expect(node).toMatchObject({ powered: false, ready: true });
  });

  it('links a Service to its ready endpoints', () => {
    let s = run(createState(), 'kubectl create deployment web --image=nginx:1.27 --replicas=2');
    s = advance(s, 30).state;
    s = run(s, 'kubectl expose deployment web --port=80');
    const svc = layoutCluster(s).services.find((v) => v.name === 'web')!;
    expect(svc.endpoints).toHaveLength(2);
  });
});

describe('podTone', () => {
  it.each([
    ['Running', '1/1', false, 'ok'],
    ['Running', '0/1', false, 'warn'],
    ['CrashLoopBackOff', '0/1', false, 'err'],
    ['ImagePullBackOff', '0/1', false, 'err'],
    ['ContainerCreating', '0/1', false, 'info'],
    ['Completed', '0/1', false, 'muted'],
    ['Running', '1/1', true, 'muted'],
  ] as const)('%s %s terminating=%s → %s', (status, ready, terminating, tone) => {
    expect(podTone(status, ready, terminating)).toBe(tone);
  });
});
