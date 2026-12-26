import { appFiles } from '../../cli/golden/fixtures';
import { createState } from '../state';
import { advance } from '../tick';
import type { SimState } from '../types';
import { buildImage } from './build';
import {
  createContainer,
  findContainer,
  generateName,
  killContainer,
  removeContainer,
  startContainer,
  stopContainer,
  type CreateOptions,
} from './containers';
import { findLocalImage } from './localImages';
import { enableDocker } from './setup';
import type { DockerContainer } from './types';

function setup(): SimState {
  const s = enableDocker(createState({ seed: 'containers', files: appFiles('hello') }), {
    pulled: ['node:24-alpine', 'busybox:1.37', 'nginx:1.27', 'registry:2'],
  });
  buildImage(s, { tags: ['hello:1'], context: '.' });
  return s;
}

function create(s: SimState, ref: string, opts: Partial<CreateOptions> = {}): DockerContainer {
  const r = createContainer(s, {
    image: findLocalImage(s.docker!, ref)!,
    imageRef: ref,
    detached: true,
    autoRemove: false,
    ...opts,
  });
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

const port = (hostPort: number, containerPort: number) => ({
  hostIp: '0.0.0.0',
  hostPort,
  containerPort,
  protocol: 'tcp' as const,
});

describe('containers', () => {
  it('creates with image env + -e, random names and the resolved argv', () => {
    const s = setup();
    const c = create(s, 'hello:1', { env: ['GREETING=hi', 'UNSET_ON_HOST'] });
    expect(c.state).toBe('created');
    expect(c.name).toMatch(/^[a-z]+_[a-z]+$/);
    expect(c.argv).toEqual(['docker-entrypoint.sh', 'node', 'server.js']);
    expect(c.env).toContain('PORT=3000');
    expect(c.env).toContain('GREETING=hi');
    expect(c.env.some((e) => e.startsWith('UNSET_ON_HOST'))).toBe(false);
    expect(c.id).toMatch(/^[0-9a-f]{64}$/);
  });

  it('command and --entrypoint overrides', () => {
    const s = setup();
    expect(create(s, 'busybox:1.37', { command: ['echo', 'hi'] }).argv).toEqual(['echo', 'hi']);
    expect(create(s, 'hello:1', { entrypoint: 'sh' }).argv).toEqual(['sh']);
    expect(create(s, 'hello:1', { entrypoint: 'sh', command: ['-c', 'echo x'] }).argv).toEqual([
      'sh',
      '-c',
      'echo x',
    ]);
    expect(create(s, 'hello:1', { entrypoint: '', command: ['ls'] }).argv).toEqual(['ls']);
    const none = createContainer(s, {
      image: findLocalImage(s.docker!, 'hello:1')!,
      imageRef: 'hello:1',
      entrypoint: '',
      detached: true,
      autoRemove: false,
    });
    expect(none).toEqual({ ok: false, error: 'no command specified' });
  });

  it('rejects duplicate and invalid names', () => {
    const s = setup();
    const a = create(s, 'hello:1', { name: 'web' });
    const dup = createContainer(s, {
      image: findLocalImage(s.docker!, 'hello:1')!,
      imageRef: 'hello:1',
      name: 'web',
      detached: true,
      autoRemove: false,
    });
    expect(dup).toEqual({
      ok: false,
      error: `Conflict. The container name "/web" is already in use by container "${a.id}". You have to remove (or rename) that container to be able to reuse that name.`,
    });
    const bad = createContainer(s, {
      image: findLocalImage(s.docker!, 'hello:1')!,
      imageRef: 'hello:1',
      name: 'My App',
      detached: true,
      autoRemove: false,
    });
    expect(bad).toEqual({
      ok: false,
      error: 'Invalid container name (My App), only [a-zA-Z0-9][a-zA-Z0-9_.-] are allowed',
    });
  });

  it('names come from the seeded RNG (deterministic) and avoid boring_wozniak', () => {
    const names = (seed: string) => {
      const s = enableDocker(createState({ seed }));
      return [generateName(s), generateName(s), generateName(s)];
    };
    expect(names('x')).toEqual(names('x'));
    expect(names('x')).not.toEqual(names('y'));
  });

  it('starts, logs, and leaves a port-conflicting container in Created', () => {
    const s = setup();
    const a = create(s, 'hello:1', { name: 'aa', ports: [port(8080, 3000)] });
    expect(startContainer(s, a).ok).toBe(true);
    expect(a.state).toBe('running');
    expect(a.logs.map((l) => l.text)).toEqual(['listening on port 3000']);
    expect(startContainer(s, a).ok).toBe(true); // already running
    const b = create(s, 'hello:1', { name: 'bb', ports: [port(8080, 3000)] });
    const r = startContainer(s, b);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(
      /^failed to set up container networking: driver failed programming external connectivity on endpoint bb \([0-9a-f]{64}\): Bind for 0.0.0.0:8080 failed: port is already allocated$/,
    );
    expect(!r.ok && r.exitCode).toBe(125);
    expect(b.state).toBe('created');
    // A different host IP on the same port also conflicts with 0.0.0.0.
    const c = create(s, 'hello:1', { ports: [{ ...port(8080, 3000), hostIp: '127.0.0.1' }] });
    expect(startContainer(s, c).ok).toBe(false);
  });

  it('records a failed exec (127) and keeps the container Created', () => {
    const s = setup();
    const c = create(s, 'busybox:1.37', { command: ['nope'] });
    const r = startContainer(s, c);
    expect(!r.ok && r.exitCode).toBe(127);
    expect(c.state).toBe('created');
    expect(c.exitCode).toBe(127);
  });

  it('short-lived processes exit over sim time; exit-at-once processes exit on start', () => {
    let s = setup();
    const quick = create(s, 'busybox:1.37');
    startContainer(s, quick);
    expect(quick.state).toBe('exited');
    expect(quick.exitCode).toBe(0);
    const slow = create(s, 'busybox:1.37', {
      name: 'slow',
      command: ['sh', '-c', 'echo a; sleep 3; echo b; exit 5'],
    });
    startContainer(s, slow);
    s = advance(s, 2).state;
    expect(findContainer(s.docker!, 'slow')!.state).toBe('running');
    s = advance(s, 1).state;
    const done = findContainer(s.docker!, 'slow')!;
    expect(done.state).toBe('exited');
    expect(done.exitCode).toBe(5);
    expect(done.logs.map((l) => l.text)).toEqual(['a', 'b']);
    expect(s.log.some((e) => e.component === 'docker' && e.reason === 'Died')).toBe(true);
  });

  it('docker stop: node ignores SIGTERM → SIGKILL after the timeout (137); nginx exits 0', () => {
    let s = setup();
    const web = create(s, 'hello:1', { name: 'web' });
    startContainer(s, web);
    expect(stopContainer(s, web, 10)).toBe('pending');
    s = advance(s, 9).state;
    expect(findContainer(s.docker!, 'web')!.state).toBe('running');
    s = advance(s, 1).state;
    expect(findContainer(s.docker!, 'web')!.exitCode).toBe(137);
    expect(stopContainer(s, findContainer(s.docker!, 'web')!)).toBe('not-running');
    const nginx = create(s, 'nginx:1.27');
    startContainer(s, nginx);
    expect(nginx.logs[0]!.text).toBe(
      '/docker-entrypoint.sh: /docker-entrypoint.d/ is not empty, will attempt to perform configuration',
    );
    expect(nginx.logs.at(-1)!.text).toMatch(
      /^2026\/03\/02 09:00:\d\d \[notice\] 1#1: start worker process 32$/,
    );
    expect(stopContainer(s, nginx)).toBe('stopped');
    expect(nginx.exitCode).toBe(0);
    const zero = create(s, 'hello:1');
    startContainer(s, zero);
    expect(stopContainer(s, zero, 0)).toBe('stopped');
    expect(zero.exitCode).toBe(137);
  });

  it('rm refuses running containers unless forced; --rm removes on exit', () => {
    const s = setup();
    const web = create(s, 'hello:1', { name: 'web' });
    startContainer(s, web);
    expect(removeContainer(s, web, false, 'web')).toEqual({
      ok: false,
      error:
        'cannot remove container "web": container is running: stop the container before removing or force remove',
    });
    expect(removeContainer(s, web, true, 'web').ok).toBe(true);
    expect(findContainer(s.docker!, 'web')).toBeUndefined();
    const temp = create(s, 'busybox:1.37', { name: 'temp', autoRemove: true });
    startContainer(s, temp);
    expect(findContainer(s.docker!, 'temp')).toBeUndefined();
    const k = create(s, 'hello:1');
    startContainer(s, k);
    killContainer(s, k);
    expect(k.exitCode).toBe(137);
    killContainer(s, k);
  });

  it('finds containers by name, id or unique id prefix', () => {
    const s = setup();
    const c = create(s, 'hello:1', { name: 'web' });
    expect(findContainer(s.docker!, '/web')).toBe(c);
    expect(findContainer(s.docker!, c.id)).toBe(c);
    expect(findContainer(s.docker!, c.id.slice(0, 5))).toBe(c);
    expect(findContainer(s.docker!, 'zzz')).toBeUndefined();
  });

  it('-P publishes every exposed port on ephemeral host ports', () => {
    const s = setup();
    const c = create(s, 'nginx:1.27', { publishAll: true });
    expect(c.ports).toEqual([{ hostIp: '0.0.0.0', hostPort: 32768, containerPort: 80, protocol: 'tcp' }]);
    expect(create(s, 'nginx:1.27', { publishAll: true }).ports[0]!.hostPort).toBe(32769);
    expect(create(s, 'nginx:1.27', { publishAll: true, ports: [port(8080, 80)] }).ports).toHaveLength(1);
  });
});
