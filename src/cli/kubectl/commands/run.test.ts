import { describe, expect, it } from 'vitest';
import { createState } from '../../../sim/state';
import { getObject } from '../../../sim/store';
import { tick } from '../../../sim/tick';
import type { SimState } from '../../../sim/types';
import { runKubectl } from '../index';
import { PROMPT_HINT, RECORDED_WARNING } from './runAttach';

function sh(state: SimState, line: string) {
  const words = line.match(/'[^']*'|\S+/g)!.map((w) => w.replace(/^'|'$/g, ''));
  const r = runKubectl(state, words);
  return {
    state: r.state,
    exitCode: r.exitCode,
    out: r.output
      .filter((o) => o.stream === 'out')
      .map((o) => o.text)
      .join('\n'),
    err: r.output
      .filter((o) => o.stream === 'err')
      .map((o) => o.text)
      .join('\n'),
  };
}

function settle(state: SimState, seconds: number): SimState {
  let s = state;
  for (let i = 0; i < seconds; i++) s = tick(s).state;
  return s;
}

/** A cluster with a ready `web` Deployment behind a `web` Service and an endpoint-less `empty` Service. */
function clusterWithWeb(): SimState {
  let s = createState({ seed: 'run-test' });
  s = sh(s, 'create deployment web --image=nginx:1.27 --replicas=2').state;
  s = sh(s, 'expose deployment web --port=80').state;
  s = sh(s, 'create service clusterip empty --tcp=80:80').state;
  return settle(s, 30);
}

function clusterIP(s: SimState, name: string): string {
  return getObject(s, 'Service', name, 'default')!.spec.clusterIP!;
}

function runRm(s: SimState, name: string, cmd: string) {
  return sh(s, `run ${name} --image=busybox:1.37 --restart=Never --rm -i -- ${cmd}`);
}

describe('kubectl run -i / --rm', () => {
  it('streams the output, deletes the pod and exits 0', () => {
    const s = clusterWithWeb();
    const r = sh(s, `run hello --image=busybox:1.37 --restart=Never --rm -i -- sh -c 'sleep 3; echo hello'`);
    expect(r.exitCode).toBe(0);
    expect(r.err).toBe(`${RECORDED_WARNING}\n${PROMPT_HINT}`);
    expect(r.out).toBe('hello\npod "hello" deleted from default namespace');
    expect(getObject(r.state, 'Pod', 'hello', 'default')).toBeUndefined();
  });

  it('keeps the pod without --rm', () => {
    const r = sh(clusterWithWeb(), `run kept --image=busybox:1.37 --restart=Never -i -- echo kept`);
    expect(r.out).toBe('kept');
    expect(getObject(r.state, 'Pod', 'kept', 'default')?.status.phase).toBe('Succeeded');
  });

  it('reports a failed container with its exit code', () => {
    const r = sh(
      clusterWithWeb(),
      `run bye --image=busybox:1.37 --restart=Never --rm -i -- sh -c 'echo bye; exit 3'`,
    );
    expect(r.exitCode).toBe(3);
    expect(r.out).toBe('bye\npod "bye" deleted from default namespace');
    expect(r.err.split('\n').at(-1)).toBe('pod default/bye terminated (Error)');
  });

  it('rejects flag combinations like kubectl does', () => {
    const s = createState({ seed: 'flags' });
    expect(sh(s, 'run a --image=busybox:1.37 --rm -- true').err).toBe(
      'error: --rm should only be used for attached containers',
    );
    expect(sh(s, 'run a --image=busybox:1.37 -t -- true').err).toBe(
      'error: -i/--stdin is required for containers with -t/--tty=true',
    );
    expect(sh(s, 'run a --image=busybox:1.37 -i --dry-run=client -- true').err).toBe(
      "error: --dry-run=[server|client] can't be used with attached containers options (--attach, --stdin, or --tty)",
    );
  });

  it('explains that interactive shells are not simulated', () => {
    const r = sh(createState({ seed: 'tty' }), 'run box --image=busybox:1.37 --rm -it -- sh');
    expect(r.exitCode).toBe(1);
    expect(r.err).toMatch(/^kubegame: interactive shells inside pods aren't simulated/);
    expect(getObject(r.state, 'Pod', 'box', 'default')).toBeUndefined();
  });

  it('gives up following a container that never exits', () => {
    const r = sh(clusterWithWeb(), 'run forever --image=busybox:1.37 --restart=Never -i -- sleep infinity');
    expect(r.exitCode).toBe(0);
    expect(r.err).toMatch(/kubegame: forever is still running/);
    expect(getObject(r.state, 'Pod', 'forever', 'default')).toBeDefined();
  });
});

describe('busybox nslookup in a pod', () => {
  const header = 'Server:\t\t10.96.0.10\nAddress:\t10.96.0.10:53\n';

  it('resolves a Service FQDN to its ClusterIP', () => {
    const s = clusterWithWeb();
    const r = runRm(s, 'dns', 'nslookup web.default.svc.cluster.local');
    expect(r.out).toBe(
      `${header}\n\nName:\tweb.default.svc.cluster.local\nAddress: ${clusterIP(s, 'web')}\n\npod "dns" deleted from default namespace`,
    );
    expect(r.exitCode).toBe(0);
  });

  it('tries the search list for a short name and exits 1 because some candidates fail', () => {
    const s = clusterWithWeb();
    const r = runRm(s, 'dns', 'nslookup web');
    const nx = (n: string) =>
      `** server can't find ${n}: NXDOMAIN\n\n** server can't find ${n}: NXDOMAIN\n\n`;
    expect(r.out).toBe(
      `${header}\n${nx('web.svc.cluster.local')}${nx('web.cluster.local')}\nName:\tweb.default.svc.cluster.local\nAddress: ${clusterIP(s, 'web')}\n\npod "dns" deleted from default namespace`,
    );
    expect(r.exitCode).toBe(1);
  });

  it('does not apply the search list to dotted names', () => {
    const r = runRm(clusterWithWeb(), 'dns', 'nslookup web.default');
    expect(r.out).toContain("** server can't find web.default: NXDOMAIN");
    expect(r.out).not.toContain('Name:');
    expect(r.exitCode).toBe(1);
  });
});

describe('busybox wget in a pod', () => {
  it('fetches the nginx page through a Service by short name and FQDN', () => {
    const s = clusterWithWeb();
    for (const host of ['web', 'web.default', 'web.default.svc.cluster.local']) {
      const r = runRm(s, 'get', `wget -qO- -T 5 http://${host}`);
      expect(r.out).toMatch(
        /^<!DOCTYPE html>\n[\s\S]*<title>Welcome to nginx!<\/title>[\s\S]*<\/html>\npod "get" deleted/,
      );
      expect(r.exitCode).toBe(0);
    }
  });

  it('prints progress without -q', () => {
    const s = clusterWithWeb();
    const r = runRm(s, 'get', 'wget -O- -T 2 http://web');
    const lines = r.out.split('\n');
    expect(lines.slice(0, 4)).toEqual([
      `Connecting to web (${clusterIP(s, 'web')}:80)`,
      'writing to stdout',
      '-                    100% |********************************|   615  0:00:00 ETA',
      'written to stdout',
    ]);
  });

  it('reports the errors busybox prints', () => {
    const s = clusterWithWeb();
    expect(runRm(s, 'a', 'wget -qO- -T 2 http://nope').out).toMatch(/^wget: bad address 'nope'$/m);
    expect(runRm(s, 'b', 'wget -qO- -T 2 http://empty').out).toMatch(
      new RegExp(
        `^wget: can't connect to remote host \\(${clusterIP(s, 'empty')}\\): Connection refused$`,
        'm',
      ),
    );
    expect(runRm(s, 'c', 'wget -qO- -T 2 http://web:8080').out).toMatch(/^wget: download timed out$/m);
    const missing = runRm(s, 'd', 'wget -qO- -T 2 http://web/missing');
    expect(missing.out).toMatch(/^wget: server returned error: HTTP\/1.1 404 Not Found$/m);
    expect(missing.exitCode).toBe(1);
  });

  it('can reach a pod directly by its IP', () => {
    const s = clusterWithWeb();
    const pod = Object.values(s.objects).find((o) => o.kind === 'Pod' && o.metadata.name.startsWith('web-'));
    const ip = pod?.kind === 'Pod' ? pod.status.podIP : undefined;
    expect(ip).toBeDefined();
    expect(runRm(s, 'direct', `wget -qO- http://${ip}`).out).toContain('Welcome to nginx!');
  });
});
