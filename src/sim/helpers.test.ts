import { describe, expect, it } from 'vitest';
import { crashContainer, killNode, restoreNode } from './faults';
import { pick, seedRng, shuffle } from './rng';
import { pickEndpoint, resolveServiceHost, routeRequest, serviceTargets } from './routing';
import {
  formatLabels,
  formatSelector,
  matchesLabelQuery,
  matchesSelector,
  parseLabelQuery,
  type QueryRequirement,
} from './selectors';
import { createState } from './state';
import { getObject } from './store';
import { applyManifest, deploymentManifest, podManifest, runningPods, serviceManifest } from './testing';
import { advance, advanceUntil } from './tick';
import { dockerHumanDuration, fromRfc3339, goDuration, humanDuration, toRfc3339 } from './time';
import type { SimState } from './types';

function withWeb(replicas = 2): SimState {
  let s = createState({ seed: 'helpers' });
  s = applyManifest(s, deploymentManifest('web', { replicas })).state;
  s = applyManifest(s, serviceManifest('web')).state;
  const r = advanceUntil(s, (x) => runningPods(x, 'web').length === replicas, 120);
  expect(r.reached).toBe(true);
  return advance(r.state, 2).state;
}

describe('time', () => {
  it('formats ages like kubectl (apimachinery HumanDuration)', () => {
    const cases: [number, string][] = [
      [-5, '0s'],
      [0, '0s'],
      [119, '119s'],
      [120, '2m'],
      [125, '2m5s'],
      [600, '10m'],
      [3 * 3600 - 1, '179m'],
      [3 * 3600, '3h'],
      [3 * 3600 + 120, '3h2m'],
      [8 * 3600, '8h'],
      [47 * 3600, '47h'],
      [48 * 3600, '2d'],
      [50 * 3600, '2d2h'],
      [8 * 86400, '8d'],
      [2 * 365 * 86400, '2y'],
      [2 * 365 * 86400 + 3 * 86400, '2y3d'],
      [9 * 365 * 86400, '9y'],
    ];
    for (const [secs, want] of cases) expect(humanDuration(secs), String(secs)).toBe(want);
  });

  it('formats Go durations', () => {
    expect(goDuration(-1)).toBe('0s');
    expect(goDuration(10)).toBe('10s');
    expect(goDuration(80)).toBe('1m20s');
    expect(goDuration(300)).toBe('5m0s');
    expect(goDuration(3600)).toBe('1h0m0s');
  });

  it("formats Docker's relative times", () => {
    const cases: [number, string][] = [
      [0, 'Less than a second'],
      [1, '1 second'],
      [30, '30 seconds'],
      [60, 'About a minute'],
      [5 * 60, '5 minutes'],
      [3600, 'About an hour'],
      [5 * 3600, '5 hours'],
      [3 * 86400, '3 days'],
      [21 * 86400, '3 weeks'],
      [90 * 86400, '3 months'],
      [3 * 365 * 86400, '3 years'],
    ];
    for (const [secs, want] of cases) expect(dockerHumanDuration(secs), String(secs)).toBe(want);
  });

  it('round-trips RFC 3339 timestamps', () => {
    expect(toRfc3339(0)).toBe('2026-03-02T09:00:00Z');
    expect(fromRfc3339(toRfc3339(4321))).toBe(4321);
    expect(fromRfc3339('not a time')).toBeUndefined();
  });
});

describe('rng helpers', () => {
  it('pick and shuffle are deterministic per seed and keep all items', () => {
    const a = seedRng('x');
    const b = seedRng('x');
    expect(pick(a, [1, 2, 3])).toBe(pick(b, [1, 2, 3]));
    const items = [1, 2, 3, 4, 5, 6];
    const sa = shuffle(a, items);
    expect(shuffle(b, items)).toEqual(sa);
    expect([...sa].sort()).toEqual(items);
    expect(() => pick(a, [])).toThrow();
  });
});

describe('selectors', () => {
  const parse = (q: string) => parseLabelQuery(q) as QueryRequirement[];
  const labels = { app: 'web', tier: 'front' };

  it('parses and matches every kubectl -l form', () => {
    expect(matchesLabelQuery(labels, parse('app=web'))).toBe(true);
    expect(matchesLabelQuery(labels, parse('app==web,tier!=db'))).toBe(true);
    expect(matchesLabelQuery(labels, parse('tier in (front, back)'))).toBe(true);
    expect(matchesLabelQuery(labels, parse('tier notin (front)'))).toBe(false);
    expect(matchesLabelQuery(labels, parse('missing notin (x)'))).toBe(true);
    expect(matchesLabelQuery(labels, parse('app'))).toBe(true);
    expect(matchesLabelQuery(labels, parse('!app'))).toBe(false);
    expect(matchesLabelQuery(undefined, parse('!app'))).toBe(true);
    expect(matchesLabelQuery(labels, parse('app!=web'))).toBe(false);
  });

  it('reports unparsable requirements', () => {
    expect(parseLabelQuery('app=web,')).toEqual({
      error: "unable to parse requirement: found '', expected: identifier",
    });
    expect(parseLabelQuery('a b c')).toEqual({ error: 'unable to parse requirement: a b c' });
  });

  it('matches LabelSelectors with expressions', () => {
    const sel = {
      matchLabels: { app: 'web' },
      matchExpressions: [
        { key: 'tier', operator: 'In' as const, values: ['front'] },
        { key: 'env', operator: 'NotIn' as const, values: ['prod'] },
        { key: 'app', operator: 'Exists' as const },
        { key: 'legacy', operator: 'DoesNotExist' as const },
      ],
    };
    expect(matchesSelector(labels, sel)).toBe(true);
    expect(matchesSelector({ ...labels, legacy: 'y' }, sel)).toBe(false);
    expect(matchesSelector({ app: 'web', tier: 'back' }, sel)).toBe(false);
    expect(formatSelector(sel)).toBe('app=web,tier in (front),env notin (prod),app,!legacy');
    expect(formatSelector(undefined)).toBe('<none>');
    expect(formatSelector({})).toBe('<none>');
    expect(formatLabels({ b: '2', a: '1' })).toBe('a=1,b=2');
    expect(formatLabels(undefined, '')).toBe('');
  });
});

describe('routing', () => {
  it('resolves cluster DNS style hosts', () => {
    expect(resolveServiceHost('web')).toEqual({ name: 'web', namespace: 'default' });
    expect(resolveServiceHost('web.shop')).toEqual({ name: 'web', namespace: 'shop' });
    expect(resolveServiceHost('web.shop.svc.cluster.local')).toEqual({ name: 'web', namespace: 'shop' });
    expect(resolveServiceHost('example.com.au')).toBeUndefined();
  });

  it('picks endpoints from a caller-supplied random number', () => {
    expect(pickEndpoint([], 0.5)).toBeUndefined();
    expect(pickEndpoint(['a', 'b'], 0)).toBe('a');
    expect(pickEndpoint(['a', 'b'], 0.99)).toBe('b');
  });

  it('routes requests to ready endpoints and explains failures', () => {
    const s = withWeb();
    const target = serviceTargets(s, 'web');
    expect(target?.endpoints).toHaveLength(2);
    const ok = routeRequest(s, 'web');
    expect(ok.ok && ok.response).toContain('Welcome to nginx!');
    const byIP = routeRequest(s, getObject(s, 'Service', 'web')!.spec.clusterIP!);
    expect(byIP.ok).toBe(true);
    expect(routeRequest(s, 'nope')).toMatchObject({ ok: false, reason: 'no-service' });

    const empty = applyManifest(s, serviceManifest('empty', { app: 'none' })).state;
    expect(routeRequest(advance(empty, 1).state, 'empty')).toMatchObject({
      ok: false,
      reason: 'no-endpoints',
    });

    let wrong = applyManifest(
      s,
      serviceManifest('wrong', { app: 'web' }, { ports: [{ port: 80, targetPort: 8080 }] }),
    ).state;
    wrong = advance(wrong, 1).state;
    expect(routeRequest(wrong, 'wrong')).toMatchObject({ ok: false, reason: 'connection-refused' });
  });
});

describe('faults', () => {
  it('kills and restores nodes once', () => {
    const s = createState({ seed: 'faults' });
    expect(killNode(s, 'node-1')).toBe(true);
    expect(killNode(s, 'node-1')).toBe(false);
    expect(killNode(s, 'nope')).toBe(false);
    expect(restoreNode(s, 'node-1')).toBe(true);
    expect(restoreNode(s, 'node-1')).toBe(false);
  });

  it('crashes a running container on the next tick', () => {
    let s = applyManifest(createState({ seed: 'crash' }), podManifest('app')).state;
    s = advanceUntil(s, (x) => runningPods(x, 'app').length === 1, 60).state;
    const draft = structuredClone(s);
    expect(crashContainer(draft, 'nope')).toBe(false);
    expect(crashContainer(draft, 'app', { container: 'missing' })).toBe(false);
    expect(crashContainer(draft, 'app', { exitCode: 2, message: 'boom' })).toBe(true);
    const after = advance(draft, 1).state;
    const cs = getObject(after, 'Pod', 'app')!.status.containerStatuses![0]!;
    const last = cs.state.terminated ?? cs.lastState.terminated;
    expect(last?.exitCode).toBe(2);
    expect(after.podRuntime[getObject(after, 'Pod', 'app')!.metadata.uid]!.containers.app!.logs).toContain(
      'boom',
    );
  });
});
