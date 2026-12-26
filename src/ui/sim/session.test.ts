import { describe, expect, it } from 'vitest';
import { createState } from '../../sim/state';
import { SimSession, type Clock } from './session';

function fakeClock() {
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let next = 1;
  const clock: Clock = {
    setInterval: (fn, ms) => {
      timers.set(next, { fn, ms });
      return next++;
    },
    clearInterval: (h) => timers.delete(h as number),
  };
  const fire = () => [...timers.values()].forEach((t) => t.fn());
  return { clock, timers, fire };
}

describe('SimSession', () => {
  it('runs commands, keeps a transcript and records API calls', () => {
    const s = new SimSession(createState({ seed: 'session' }));
    let notified = 0;
    s.subscribe(() => notified++);
    s.run('kubectl create deployment web --image=nginx:1.27');
    const snap = s.getSnapshot();
    expect(snap.entries).toHaveLength(1);
    expect(snap.entries[0]!.output[0]!.text).toBe('deployment.apps/web created');
    expect(snap.lastFlow?.calls[0]).toMatchObject({ verb: 'create', kind: 'Deployment', name: 'web' });
    expect(notified).toBe(1);
    expect(s.commandHistory()).toEqual(['kubectl create deployment web --image=nginx:1.27']);
    s.run('clear');
    expect(s.getSnapshot().entries).toEqual([]);
  });

  it('plays, pauses and changes speed on its clock', () => {
    const { clock, timers, fire } = fakeClock();
    const s = new SimSession(createState({ seed: 'clock' }), { clock });
    s.play();
    expect(timers.size).toBe(1);
    expect([...timers.values()][0]!.ms).toBe(1000);
    fire();
    fire();
    expect(s.state.tick).toBe(2);
    s.setSpeed(4);
    expect([...timers.values()][0]!.ms).toBe(250);
    s.pause();
    expect(timers.size).toBe(0);
    s.step();
    expect(s.state.tick).toBe(3);
    s.togglePlay();
    expect(s.getSnapshot().playing).toBe(true);
    s.dispose();
    expect(s.getSnapshot().playing).toBe(false);
  });

  it('applies editor text as a workspace file', () => {
    const s = new SimSession(createState({ seed: 'apply' }));
    const entry = s.applyFile(
      'pod.yaml',
      'apiVersion: v1\nkind: Pod\nmetadata:\n  name: hello\nspec:\n  containers:\n  - name: c\n    image: nginx:1.27\n',
    );
    expect(entry.command).toBe('kubectl apply -f pod.yaml');
    expect(entry.output[0]!.text).toBe('pod/hello created');
    expect(s.state.files['pod.yaml']).toContain('kind: Pod');
  });

  it('passes suggestions to listeners and records cancelled lines', () => {
    const s = new SimSession(createState({ seed: 'suggest' }));
    const seen: string[] = [];
    const off = s.onSuggest((t) => seen.push(t));
    s.suggest('kubectl get pods');
    off();
    s.suggest('ignored');
    expect(seen).toEqual(['kubectl get pods']);
    s.cancelLine('kubectl get po');
    expect(s.getSnapshot().entries[0]).toMatchObject({ command: 'kubectl get po^C', exitCode: 130 });
    s.clearScreen();
    expect(s.getSnapshot().entries).toEqual([]);
  });

  it('respects lesson gating and reset', () => {
    const s = new SimSession(createState({ seed: 'gate' }), { enabled: { kubectl: false } });
    expect(s.run('kubectl get pods').exitCode).toBe(1);
    s.reset(createState({ seed: 'gate2' }));
    expect(s.getSnapshot().entries).toEqual([]);
    expect(s.history).toEqual([]);
  });
});
