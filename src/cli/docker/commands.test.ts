import { enableDocker, type DockerOptions } from '../../sim/docker/setup';
import { createState } from '../../sim/state';
import { advance } from '../../sim/tick';
import type { SimState } from '../../sim/types';
import { appFiles, realFixture } from '../golden/fixtures';
import { parseFixture } from '../golden/normalize';
import { tokenize } from '../tokenize';
import { curlDocker, parseLocalUrl } from './curl';
import { splitRunArgs } from './commands/run';
import { runDocker } from './index';
import { HUB_PUSH_DENIED } from '../../sim/docker/registry';

interface Ran {
  out: string;
  err: string;
  code: number;
  ticks: number;
}

class Term {
  state: SimState;
  constructor(files: Record<string, string> = appFiles('hello'), opts: DockerOptions = {}) {
    this.state = enableDocker(createState({ seed: 'cli', files }), {
      pulled: ['node:24-alpine', 'busybox:1.37', 'nginx:1.27', 'registry:2', 'python:3.13-slim'],
      ...opts,
    });
  }
  sh(line: string): Ran {
    const t = tokenize(line);
    if (!t.ok) throw new Error(t.error);
    const r = runDocker(t.words.slice(1), { state: this.state });
    this.state = r.state;
    const pick = (s: 'out' | 'err') =>
      r.output
        .filter((c) => c.stream === s)
        .map((c) => c.text)
        .join('\n');
    return { out: pick('out'), err: pick('err'), code: r.exitCode, ticks: r.ticks };
  }
  wait(seconds: number): void {
    this.state = advance(this.state, seconds).state;
  }
  curl(url: string): string {
    const r = curlDocker(this.state, url);
    this.state = r.state;
    return r.output.map((c) => c.text).join('\n');
  }
}

describe('dispatcher', () => {
  it('prints help, unknown commands and unsupported ones', () => {
    const t = new Term();
    expect(t.sh('docker').out).toContain('kubegame supports these commands:');
    expect(t.sh('docker help').code).toBe(0);
    expect(t.sh('docker frobnicate')).toMatchObject({
      err: "docker: unknown command: docker frobnicate\n\nRun 'docker --help' for more information",
      code: 1,
    });
    expect(t.sh('docker exec web ls').err).toBe('kubegame: docker exec is not supported in this simulator.');
    expect(t.sh('docker --version').err).toBe(
      'kubegame: docker --version is not supported in this simulator.',
    );
    expect(t.sh('docker volume ls').err).toBe('kubegame: docker volume is not supported in this simulator.');
    expect(t.sh('docker image prune').err).toBe(
      'kubegame: docker image prune is not supported in this simulator.',
    );
    expect(t.sh('docker image').err).toBe('kubegame: docker image is not supported in this simulator.');
    expect(t.sh('docker image ls').out).toMatch(/^IMAGE/);
    expect(t.sh('docker container ls').out).toMatch(/^CONTAINER ID/);
    expect(t.sh('docker ps --help')).toMatchObject({ code: 0 });
  });

  it('tells the learner when docker is not part of the lesson', () => {
    const r = runDocker(['ps'], { state: createState() });
    expect(r.exitCode).toBe(1);
    expect(r.output[0]!.text).toBe('kubegame: docker is not available in this lesson.');
    const off = runDocker(['ps'], { state: enableDocker(createState()), enabled: { docker: false } });
    expect(off.exitCode).toBe(1);
  });

  it('does not mutate the input state', () => {
    const t = new Term();
    const before = structuredClone(t.state);
    runDocker(['run', '-d', 'nginx:1.27'], { state: t.state });
    expect(t.state).toEqual(before);
  });

  it('reports flag errors with the docker CLI wording', () => {
    const t = new Term();
    expect(t.sh('docker ps --bogus')).toEqual({
      out: '',
      err: "unknown flag: --bogus\n\nUsage:  docker ps [OPTIONS]\n\nRun 'docker ps --help' for more information",
      code: 125,
      ticks: 0,
    });
    expect(t.sh('docker ps -z').err).toMatch(/^unknown shorthand flag: 'z' in -z/);
    expect(t.sh('docker logs --tail').err).toMatch(/^flag needs an argument: --tail/);
    expect(t.sh('docker run -v /a:/b nginx:1.27').err).toBe(
      'kubegame: the -v flag is not supported in this simulator.',
    );
    expect(t.sh('docker logs').err).toBe(
      "docker: 'docker logs' requires 1 argument\n\nUsage:  docker logs [OPTIONS] CONTAINER\n\nRun 'docker logs --help' for more information",
    );
    expect(t.sh('docker build').err).toMatch(/^ERROR: "docker buildx build" requires exactly 1 argument\./);
  });
});

describe('docker build', () => {
  it('prints the TTY final frame by default and plain output with --progress=plain', () => {
    const t = new Term();
    const tty = t.sh('docker build -t hello:1 .');
    expect(tty.code).toBe(0);
    expect(tty.ticks).toBeGreaterThan(0);
    expect(tty.out.split('\n')[0]).toMatch(
      /^\[\+\] Building \d+\.\ds \(\d+\/\d+\) FINISHED\s+docker:default$/,
    );
    expect(tty.out).toContain(' => [internal] load build definition from Dockerfile');
    expect(tty.out).toContain(' => => naming to docker.io/library/hello:1');
    const plain = t.sh('docker build --progress=plain -t hello:1 .');
    expect(plain.out.split('\n')[0]).toBe('#0 building with "default" instance using docker driver');
    expect(plain.out).toMatch(/#\d+ \[3\/5\] COPY package\.json \.\n#\d+ CACHED/);
    const quiet = t.sh('docker build -q .');
    expect(quiet.out).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(t.sh('docker build --progress=quiet -t x .').out).toMatch(/^sha256:/);
    expect(t.sh('docker build --progress=fancy .').code).toBe(1);
    expect(t.sh('docker images hello').out.split('\n')).toHaveLength(2);
  });

  it('reports Dockerfile errors with an excerpt and fails RUN steps with their output', () => {
    const t = new Term({ Dockerfile: 'FROM node:24-alpine\nWORKDIR /app\nRUN npm ci\n' });
    const r = t.sh('docker build --progress=plain -t bad .');
    expect(r.code).toBe(1);
    // The error box keeps the last 10 log lines, like BuildKit.
    expect(r.err).toContain(' > [3/3] RUN npm ci:');
    expect(r.err).toContain('npm error Clean install a project');
    expect(r.err).toContain('Dockerfile:3');
    expect(r.err).toContain('   3 | >>> RUN npm ci');
    expect(r.err).toMatch(
      /ERROR: failed to build: failed to solve: process "\/bin\/sh -c npm ci" did not complete successfully: exit code: 1$/,
    );
    const tty = t.sh('docker build -t bad .');
    expect(tty.out).toContain('ERROR [3/3] RUN npm ci');
    const parse = new Term({ Dockerfile: 'FROM node:24-alpine\nCOPPY . .\n' }).sh('docker build .');
    expect(parse.err).toContain('unknown instruction: COPPY (did you mean copy?)');
    const missing = new Term({}).sh('docker build .');
    expect(missing.err).toMatch(/failed to read dockerfile: open Dockerfile: no such file or directory$/);
    const f = new Term({ 'web.Dockerfile': 'FROM busybox:1.37\n' }).sh(
      'docker build -f web.Dockerfile -t w .',
    );
    expect(f.code).toBe(0);
    const unsupported = new Term({ Dockerfile: 'FROM busybox:1.37\nARG X=1\n' }).sh('docker build .');
    expect(unsupported.err).toBe('kubegame: the ARG instruction is not supported in this simulator.');
    const badTag = t.sh('docker build -t Bad .');
    expect(badTag.err).toContain('invalid tag "Bad": repository name must be lowercase');
  });

  it('builds from a subdirectory context', () => {
    const t = new Term({ 'app/Dockerfile': 'FROM busybox:1.37\nCOPY a.txt /\n', 'app/a.txt': 'x' });
    expect(t.sh('docker build -t sub app').code).toBe(0);
    expect(t.sh('docker build -t sub nope').err).toMatch(/nope/);
  });
});

describe('docker run, ps, logs, stop, rm', () => {
  it('runs detached, lists, logs, stops after the grace period, and removes', () => {
    const t = new Term();
    t.sh('docker build -t hello:1 .');
    const id = t.sh('docker run -d --name web -p 8080:3000 -e GREETING=hej hello:1').out;
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(t.curl('localhost:8080')).toBe('hej');
    const ps = t.sh('docker ps').out.split('\n');
    expect(ps[0]).toMatch(/^CONTAINER ID\s+IMAGE\s+COMMAND\s+CREATED\s+STATUS\s+PORTS\s+NAMES$/);
    expect(ps[1]).toContain('"docker-entrypoint.s…"');
    expect(ps[1]).toContain('0.0.0.0:8080->3000/tcp, [::]:8080->3000/tcp');
    expect(ps[1]).toMatch(/Up \d+ seconds|Up Less than a second/);
    expect(t.sh('docker ps -q').out).toBe(id.slice(0, 12));
    expect(t.sh('docker ps -q --no-trunc').out).toBe(id);
    expect(t.sh('docker ps -q --filter name=web').out).toBe(id.slice(0, 12));
    expect(t.sh('docker ps -q --filter name=zzz').out).toBe('');
    expect(t.sh('docker ps -q --filter ancestor=hello:1').out).toBe(id.slice(0, 12));
    expect(t.sh('docker ps -q --filter status=exited').out).toBe('');
    expect(t.sh('docker ps -q --filter id=' + id.slice(0, 6)).out).toBe(id.slice(0, 12));
    expect(t.sh('docker ps --filter bogus=1').code).not.toBe(0);
    expect(t.sh('docker logs web').out).toBe('listening on port 3000\nGET /');
    expect(t.sh('docker logs --tail 1 web').out).toBe('GET /');
    expect(t.sh('docker logs -t web').out).toMatch(/^2026-03-02T09:\d\d:\d\d\.\d+Z listening on port 3000/);
    expect(t.sh('docker logs nope').err).toBe('Error response from daemon: No such container: nope');
    expect(t.sh('docker rm web').err).toBe(
      'Error response from daemon: cannot remove container "web": container is running: stop the container before removing or force remove',
    );
    const stop = t.sh('docker stop web');
    expect(stop).toMatchObject({ out: 'web', code: 0, ticks: 10 });
    expect(t.sh('docker ps -a').out).toContain('Exited (137)');
    expect(t.sh('docker stop web').out).toBe('web');
    expect(t.sh('docker stop nope').err).toBe('Error response from daemon: No such container: nope');
    expect(t.sh('docker rm web').out).toBe('web');
    expect(t.sh('docker rm web').err).toBe('Error response from daemon: No such container: web');
  });

  it('stop -t and rm -f', () => {
    const t = new Term();
    t.sh('docker build -t hello:1 .');
    t.sh('docker run -d --name a1 hello:1');
    t.sh('docker run -d --name a2 hello:1');
    expect(t.sh('docker stop -t 2 a1').ticks).toBe(2);
    expect(t.sh('docker rm -f a2').out).toBe('a2');
    expect(t.sh('docker stop -t x a1').code).toBe(125);
  });

  it('runs in the foreground until short-lived containers exit, with --rm', () => {
    const t = new Term();
    const r = t.sh("docker run --rm busybox:1.37 sh -c 'echo one; sleep 2; echo two; exit 3'");
    expect(r).toMatchObject({ out: 'one\ntwo', code: 3, ticks: 2 });
    expect(t.sh('docker ps -aq').out).toBe('');
    const kept = t.sh('docker run --name echo busybox:1.37 echo hi');
    expect(kept.out).toBe('hi');
    expect(t.sh('docker ps -a').out).toContain('Exited (0)');
    const long = t.sh('docker run --rm --name srv nginx:1.27');
    expect(long.err).toContain('kubegame: srv keeps running.');
    t.sh('docker stop srv');
    expect(t.sh('docker ps -aq --filter name=srv').out).toBe('');
  });

  it('pulls missing images on run and reports run errors', () => {
    const t = new Term();
    const r = t.sh('docker run -d alpine:3.22 sleep 100');
    expect(r.err).toMatch(
      /^Unable to find image 'alpine:3\.22' locally\n3\.22: Pulling from library\/alpine/,
    );
    expect(r.err).toContain('Status: Downloaded newer image for alpine:3.22');
    expect(t.sh('docker run nosuch').err).toBe(
      "Unable to find image 'nosuch:latest' locally\ndocker: Error response from daemon: pull access denied for nosuch, repository does not exist or may require 'docker login'\n\nRun 'docker run --help' for more information",
    );
    expect(t.sh('docker run Bad').err).toBe(
      "docker: invalid reference format: repository name (library/Bad) must be lowercase.\n\nRun 'docker run --help' for more information",
    );
    expect(t.sh('docker run busybox:1.37 nope')).toMatchObject({ code: 127 });
    expect(t.sh('docker run -p 80 -p abc:80 nginx:1.27').err).toContain('invalid hostPort: abc');
    expect(t.sh('docker run -p 8080:x nginx:1.27').err).toContain('invalid containerPort: x');
    expect(t.sh('docker run -p 8080:80/sctp nginx:1.27').err).toContain('invalid proto: sctp');
    expect(t.sh('docker run -it busybox:1.37 sh').err).toContain('interactive containers');
    expect(t.sh('docker run').err).toMatch(/requires at least 1 argument/);
    t.sh('docker run -d --name n1 -p 8080:80 nginx:1.27');
    const conflict = t.sh('docker run -d --name n2 -p 8080:80 nginx:1.27');
    expect(conflict.code).toBe(125);
    expect(conflict.out).toMatch(/^[0-9a-f]{64}$/);
    expect(conflict.err).toContain('port is already allocated');
    expect(t.sh('docker run -d --name n1 nginx:1.27').err).toContain(
      'Conflict. The container name "/n1" is already in use',
    );
    const eph = t.sh('docker run -d -p 127.0.0.1::80 nginx:1.27');
    expect(eph.code).toBe(0);
    expect(t.sh('docker ps').out).toContain('127.0.0.1:32768->80/tcp');
  });

  it('splits run args at the image', () => {
    expect(splitRunArgs(['-d', '-p', '80:80', '--name=x', 'img', 'ls', '-l'])).toEqual({
      flagWords: ['-d', '-p', '80:80', '--name=x'],
      image: 'img',
      command: ['ls', '-l'],
    });
    expect(splitRunArgs(['-dp', '80:80', 'img'])).toMatchObject({ image: 'img' });
    expect(splitRunArgs(['--', 'img', 'x'])).toMatchObject({ image: 'img', command: ['x'] });
    expect(splitRunArgs(['--bogus', 'img'])).toEqual({ flagWords: ['--bogus'], command: [] });
    expect(splitRunArgs(['-d'])).toEqual({ flagWords: ['-d'], command: [] });
  });
});

describe('images, tag, history, pull, push', () => {
  it('lists images with filters and -q', () => {
    const t = new Term();
    const out = t.sh('docker images').out.split('\n');
    expect(out[0]).toMatch(/^IMAGE\s+ID\s+DISK USAGE\s+CONTENT SIZE\s+EXTRA$/);
    expect(out.some((l) => l.startsWith('busybox:1.37 '))).toBe(true);
    expect(t.sh('docker images busybox').out.split('\n')).toHaveLength(2);
    expect(t.sh('docker images busybox:9').out.split('\n')).toHaveLength(1);
    expect(t.sh('docker images -q busybox').out).toMatch(/^[0-9a-f]{12}$/);
    expect(t.sh('docker images -q --no-trunc busybox').out).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('tags images and shows history', () => {
    const t = new Term();
    expect(t.sh('docker tag busybox:1.37 me/box:1').code).toBe(0);
    expect(t.sh('docker images me/box').out).toContain('me/box:1');
    expect(t.sh('docker tag nope:1 x:1').err).toBe('Error response from daemon: No such image: nope:1');
    expect(t.sh('docker tag busybox:1.37 Bad').err).toMatch(/invalid reference format/);
    expect(t.sh('docker tag busybox:1.37').code).toBe(1);
    const h = t.sh('docker history busybox:1.37').out.split('\n');
    expect(h[0]).toMatch(/^IMAGE\s+CREATED\s+CREATED BY\s+SIZE\s+COMMENT$/);
    expect(h[1]).toMatch(/^[0-9a-f]{12} /);
    expect(t.sh('docker history --no-trunc busybox:1.37').out).toContain('sha256:');
    expect(t.sh('docker history -q busybox:1.37').out.split('\n')[0]).toMatch(/^[0-9a-f]{12}$/);
    expect(t.sh('docker history nope').err).toBe('Error response from daemon: No such image: nope:latest');
  });

  it('pulls images', () => {
    const t = new Term();
    const p = t.sh('docker pull alpine');
    expect(p.out.split('\n')[0]).toBe('Using default tag: latest');
    expect(p.out).toContain('Pull complete');
    expect(p.out.split('\n').at(-1)).toBe('docker.io/library/alpine:latest');
    expect(t.sh('docker pull alpine').out).toContain('Status: Image is up to date for alpine:latest');
    expect(t.sh('docker pull nope').err).toBe(
      "Error response from daemon: pull access denied for nope, repository does not exist or may require 'docker login'",
    );
    expect(t.sh('docker pull').code).toBe(1);
  });

  it('pushes to a local registry and fails for Docker Hub', () => {
    const t = new Term();
    t.sh('docker build -t hello:1 .');
    t.sh('docker tag hello:1 localhost:5000/hello:1');
    const refused = t.sh('docker push localhost:5000/hello:1');
    expect(refused.code).toBe(1);
    expect(refused.err).toContain('connect: connection refused');
    t.sh('docker run -d --name registry -p 5000:5000 registry:2');
    const ok = t.sh('docker push localhost:5000/hello:1');
    expect(ok.code).toBe(0);
    expect(ok.out.split('\n')[0]).toBe('The push refers to repository [localhost:5000/hello]');
    expect(ok.out).toMatch(/1: digest: sha256:[0-9a-f]{64} size: 856$/);
    expect(t.curl('http://localhost:5000/v2/_catalog')).toBe('{"repositories":["hello"]}');
    expect(t.sh('docker push localhost:5000/hello:1').out).toContain('Layer already exists');
    const denied = t.sh('docker push hello:1');
    expect(denied.err).toBe(HUB_PUSH_DENIED);
    expect(t.sh('docker push nope:1').err).toBe(
      'Error response from daemon: An image does not exist locally with the tag: nope:1',
    );
  });
});

describe('curl helper', () => {
  it('parses local URLs', () => {
    expect(parseLocalUrl('localhost:8080/x')).toEqual({ host: 'localhost', port: 8080, path: '/x' });
    expect(parseLocalUrl('http://127.0.0.1')).toEqual({ host: '127.0.0.1', port: 80, path: '/' });
    expect(parseLocalUrl('example.com')).toBeUndefined();
    expect(parseLocalUrl('http://pebble:8080')).toBeUndefined();
    expect(parseLocalUrl('http://pebble:8080', 'pebble')).toEqual({ host: 'pebble', port: 8080, path: '/' });
  });

  it("resolves the machine's own host name", () => {
    let state = enableDocker(createState({ seed: 'h' }), { hostname: 'pebble' });
    expect(curlDocker(state, 'http://pebble:8080').output[0]?.text).toBe(
      'curl: (7) Failed to connect to pebble port 8080 after 0 ms: Could not connect to server',
    );
    state = enableDocker(createState({ seed: 'h' }));
    expect(curlDocker(state, 'http://pebble:8080').output[0]?.text).toBe(
      'curl: (6) Could not resolve host: pebble',
    );
  });

  it('a refused connection reads like curl 8.10+ (fixtures/real/docker/curl-refused.txt)', () => {
    const [real] = parseFixture(realFixture('docker/curl-refused'));
    const t = new Term();
    expect(curlDocker(t.state, 'http://localhost:9').output[0]?.text).toBe(real!.output.trim());
  });

  it('prints curl errors', () => {
    const t = new Term();
    expect(t.curl('localhost:9')).toBe(
      'curl: (7) Failed to connect to localhost port 9 after 0 ms: Could not connect to server',
    );
    expect(t.curl('https://example.com/x')).toBe('curl: (6) Could not resolve host: example.com');
    t.sh('docker run -d -p 8081:9999 nginx:1.27');
    expect(t.curl('localhost:8081')).toBe('curl: (56) Recv failure: Connection reset by peer');
    t.sh('docker run -d -p 5001:5000 registry:2');
    expect(curlDocker(t.state, 'localhost:5001/').output).toEqual([]);
  });
});

describe('determinism', () => {
  it('the same seed and commands give identical state and output', () => {
    const script = [
      'docker build -t hello:1 .',
      'docker run -d --name web -p 8080:3000 hello:1',
      'docker run -d nginx:1.27',
      'docker run --rm busybox:1.37 echo hi',
      'docker pull alpine:3.22',
      'docker stop web',
      'docker ps -a',
      'docker images',
    ];
    const play = () => {
      const t = new Term();
      const outs = script.map((l) => t.sh(l));
      t.wait(30);
      return { outs, state: t.state };
    };
    const a = play();
    const b = play();
    expect(a.outs).toEqual(b.outs);
    expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
  });
});
