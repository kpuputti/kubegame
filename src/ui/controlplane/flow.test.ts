import { describe, expect, it } from 'vitest';
import { buildFlowStory } from './flow';

describe('buildFlowStory', () => {
  it('returns nothing without calls', () => {
    expect(buildFlowStory([])).toBeUndefined();
  });

  it('read requests never leave the API server and etcd', () => {
    const story = buildFlowStory([{ verb: 'list', kind: 'Pod' }])!;
    expect(story.title).toBe('GET Pod objects');
    const parts = new Set(story.steps.flatMap((s) => [s.from, s.to]));
    expect([...parts].sort()).toEqual(['apiserver', 'etcd', 'kubectl']);
    expect(story.steps.at(-1)!.caption).toMatch(/Nothing in the cluster changed/);
  });

  it('a Deployment write goes through every component in order', () => {
    const story = buildFlowStory([
      { verb: 'get', kind: 'Deployment', name: 'web' },
      { verb: 'create', kind: 'Deployment', name: 'web' },
    ])!;
    expect(story.title).toBe('POST Deployment "web"');
    expect(story.extraCalls).toBe(1);
    const visited = story.steps.map((s) => s.to);
    const order = ['apiserver', 'etcd', 'kubectl', 'controllers', 'scheduler', 'node'] as const;
    let last = -1;
    for (const c of order) {
      const i = visited.indexOf(c);
      expect(i, c).toBeGreaterThan(last);
      last = i;
    }
  });

  it('only the API server ever talks to etcd', () => {
    for (const kind of ['Deployment', 'ReplicaSet', 'Pod', 'Service', 'Node', 'ConfigMap']) {
      for (const verb of ['create', 'patch', 'delete'] as const) {
        const story = buildFlowStory([{ verb, kind, name: 'x' }])!;
        for (const s of story.steps) {
          if (s.to === 'etcd' || s.from === 'etcd') expect([s.from, s.to]).toContain('apiserver');
          // Every hop goes through the API server: components never talk to each other directly.
          if (s.from !== s.to) expect([s.from, s.to]).toContain('apiserver');
        }
      }
    }
  });

  it('a pod delete mentions the grace period and the replacement', () => {
    const story = buildFlowStory([{ verb: 'delete', kind: 'Pod', name: 'web-1' }])!;
    const text = story.steps.map((s) => s.caption).join(' ');
    expect(story.title).toBe('DELETE Pod "web-1"');
    expect(text).toMatch(/grace period/);
    // A Pod marked for deletion stops counting at once, so the replacement comes before the kubelet stops it.
    const replace = story.steps.findIndex((s) => /replacement/.test(s.caption));
    const sigterm = story.steps.findIndex((s) => /asks the containers to stop/.test(s.caption));
    expect(replace).toBeGreaterThan(-1);
    expect(replace).toBeLessThan(sigterm);
  });
});
