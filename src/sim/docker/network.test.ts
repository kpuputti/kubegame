import { appFiles } from '../../cli/golden/fixtures';
import { createState } from '../state';
import { advance } from '../tick';
import type { SimState } from '../types';
import { buildImage } from './build';
import { createContainer, removeContainer, startContainer, type CreateOptions } from './containers';
import { findLocalImage, tagImage } from './localImages';
import { containerOnHostPort, requestHostPort } from './network';
import { pullImage, pushImage } from './registry';
import { enableDocker } from './setup';
import type { DockerContainer } from './types';

function setup(): SimState {
  const s = enableDocker(createState({ seed: 'net', files: appFiles('hello') }), {
    pulled: ['node:24-alpine', 'nginx:1.27', 'registry:2', 'python:3.13-slim'],
  });
  buildImage(s, { tags: ['hello:1'], context: '.' });
  return s;
}

function run(
  s: SimState,
  ref: string,
  hostPort: number,
  containerPort: number,
  opts: Partial<CreateOptions> = {},
): DockerContainer {
  const r = createContainer(s, {
    image: findLocalImage(s.docker!, ref)!,
    imageRef: ref,
    detached: true,
    autoRemove: false,
    ports: [{ hostIp: '0.0.0.0', hostPort, containerPort, protocol: 'tcp' }],
    ...opts,
  });
  if (!r.ok) throw new Error(r.error);
  const started = startContainer(s, r.value);
  if (!started.ok) throw new Error(started.error);
  return r.value;
}

describe('requestHostPort', () => {
  it('reaches the app through the published port and logs the request', () => {
    const s = setup();
    run(s, 'hello:1', 8080, 3000, { name: 'web' });
    expect(containerOnHostPort(s, 8080)?.name).toBe('web');
    const { state, result } = requestHostPort(s, 8080, '/hi');
    expect(result).toEqual({ ok: true, status: 200, body: 'hello from the container\n', container: 'web' });
    expect(state.docker!.containers[0]!.logs.at(-1)!.text).toBe('GET /hi');
    // The input state is untouched.
    expect(s.docker!.containers[0]!.logs).toHaveLength(1);
  });

  it('refuses unpublished ports and resets when the app listens elsewhere', () => {
    const s = setup();
    expect(requestHostPort(s, 9999).result).toEqual({ ok: false, error: 'refused' });
    run(s, 'hello:1', 8081, 80);
    expect(requestHostPort(s, 8081).result).toEqual({ ok: false, error: 'reset' });
  });

  it('waits for readyAfterSeconds', () => {
    let s = setup();
    s.docker!.programs['server.js'] = { ...s.docker!.programs['server.js'], readyAfterSeconds: 3 };
    run(s, 'hello:1', 8080, 3000);
    expect(requestHostPort(s, 8080).result).toEqual({ ok: false, error: 'reset' });
    s = advance(s, 3).state;
    expect(requestHostPort(s, 8080).result.ok).toBe(true);
  });

  it('nginx serves its welcome page, 404s, and logs in combined format', () => {
    const s = setup();
    run(s, 'nginx:1.27', 8080, 80);
    const home = requestHostPort(s, 8080, '/');
    expect(home.result.ok && home.result.body).toContain('<title>Welcome to nginx!</title>');
    expect(home.state.docker!.containers[0]!.logs.at(-1)!.text).toContain('"GET / HTTP/1.1" 200 615 ');
    const missing = requestHostPort(home.state, 8080, '/nope');
    expect(missing.result.ok && missing.result.status).toBe(404);
    expect(missing.result.ok && missing.result.body).toContain('<hr><center>nginx/1.27.5</center>');
    const log = missing.state.docker!.containers[0]!.logs.at(-1)!.text;
    expect(log).toMatch(
      /^172\.17\.0\.1 - - \[02\/Mar\/2026:09:\d\d:\d\d \+0000\] "GET \/nope HTTP\/1\.1" 404 153 "-" "curl\/8\.\d+\.\d+" "-"$/,
    );
  });

  it('python http.server serves files from the working directory', () => {
    const s = setup();
    const img = findLocalImage(s.docker!, 'python:3.13-slim')!;
    img.fs['/srv/index.html'] = { content: '<h1>hi</h1>\n' };
    run(s, 'python:3.13-slim', 8000, 8000, {
      command: ['python', '-m', 'http.server'],
      entrypoint: undefined,
    });
    s.docker!.containers[0]!.behaviour.staticRoot = '/srv';
    const r = requestHostPort(s, 8000, '/');
    expect(r.result.ok && r.result.body).toBe('<h1>hi</h1>\n');
  });
});

describe('registry', () => {
  it('pulls base images, reports up to date, and new layers', () => {
    const s = enableDocker(createState());
    const first = pullImage(s, 'busybox:1.37');
    expect(first.ok && first.value.upToDate).toBe(false);
    expect(first.ok && first.value.newLayers.length).toBe(1);
    const again = pullImage(s, 'busybox:1.37');
    expect(again.ok && again.value.upToDate).toBe(true);
    const latest = pullImage(s, 'busybox');
    expect(latest.ok && latest.value.newLayers).toEqual([]);
    expect(latest.ok && latest.value.ref.defaultTag).toBe(true);
  });

  it('pull errors match the daemon', () => {
    const s = enableDocker(createState());
    expect(pullImage(s, 'nosuchimage')).toEqual({
      ok: false,
      error: "pull access denied for nosuchimage, repository does not exist or may require 'docker login'",
    });
    expect(pullImage(s, 'busybox:9.9')).toEqual({
      ok: false,
      error:
        'failed to resolve reference "docker.io/library/busybox:9.9": docker.io/library/busybox:9.9: not found',
    });
    expect(pullImage(s, 'Busybox')).toEqual({
      ok: false,
      error: 'invalid reference format: repository name (library/Busybox) must be lowercase',
    });
    expect(pullImage(s, 'localhost:5000/hello:1')).toEqual({
      ok: false,
      error:
        'failed to resolve reference "localhost:5000/hello:1": failed to do request: Head "http://localhost:5000/v2/hello/manifests/1": dial tcp [::1]:5000: connect: connection refused',
    });
  });

  it('pushes to a running local registry, serves its catalog, and pulls back', () => {
    const s = setup();
    const img = findLocalImage(s.docker!, 'hello:1')!;
    tagImage(s.docker!, img, 'localhost:5000/hello:1');
    const refused = pushImage(s, 'localhost:5000/hello:1');
    expect(!refused.ok && refused.error).toBe(
      'Get "http://localhost:5000/v2/": dial tcp [::1]:5000: connect: connection refused',
    );
    const reg = run(s, 'registry:2', 5000, 5000, { name: 'registry' });
    const pushed = pushImage(s, 'localhost:5000/hello:1');
    expect(pushed.ok).toBe(true);
    if (!pushed.ok) return;
    expect(pushed.value.repository).toBe('localhost:5000/hello');
    expect(pushed.value.blobs.every((b) => !b.existed)).toBe(true);
    expect(pushed.value.digest).toBe(img.id);
    const again = pushImage(s, 'localhost:5000/hello:1');
    expect(again.ok && again.value.blobs.every((b) => b.existed)).toBe(true);

    expect(requestHostPort(s, 5000, '/v2/').result).toMatchObject({ status: 200, body: '{}' });
    expect(requestHostPort(s, 5000, '/v2/_catalog').result).toMatchObject({
      body: '{"repositories":["hello"]}\n',
    });
    expect(requestHostPort(s, 5000, '/v2/hello/tags/list').result).toMatchObject({
      body: '{"name":"hello","tags":["1"]}\n',
    });
    expect(requestHostPort(s, 5000, '/v2/nope/tags/list').result).toMatchObject({ status: 404 });
    expect(requestHostPort(s, 5000, '/').result).toMatchObject({ status: 200, body: '' });

    expect(pullImage(s, 'localhost:5000/hello:2')).toEqual({
      ok: false,
      error: 'failed to resolve reference "localhost:5000/hello:2": localhost:5000/hello:2: not found',
    });
    const pulled = pullImage(s, 'localhost:5000/hello:1');
    expect(pulled.ok && pulled.value.upToDate).toBe(true);

    // Removing the registry container drops its data.
    removeContainer(s, reg, true, 'registry');
    run(s, 'registry:2', 5000, 5000, { name: 'registry2' });
    expect(requestHostPort(s, 5000, '/v2/_catalog').result).toMatchObject({ body: '{"repositories":[]}\n' });
  });

  it('push to Docker Hub is denied and missing tags are reported', () => {
    const s = setup();
    const denied = pushImage(s, 'hello:1');
    expect(!denied.ok && denied.error).toBe('denied: requested access to the resource is denied');
    expect(!denied.ok && denied.lines?.[0]).toBe('The push refers to repository [docker.io/library/hello]');
    expect(pushImage(s, 'hello:2')).toEqual({
      ok: false,
      error: 'An image does not exist locally with the tag: hello:2',
    });
    expect(pushImage(s, 'BAD')).toMatchObject({ ok: false });
  });
});
