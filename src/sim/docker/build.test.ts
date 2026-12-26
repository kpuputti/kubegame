import { appFiles } from '../../cli/golden/fixtures';
import { createState } from '../state';
import type { SimState } from '../types';
import { buildImage, contextFiles, type BuildOptions, type BuildReport } from './build';
import { isDir } from './fs';
import { findLocalImage } from './localImages';
import { enableDocker } from './setup';

const HELLO = appFiles('hello');

function setup(
  files: Record<string, string> = HELLO,
  pulled = ['node:24-alpine', 'busybox:1.37', 'python:3.13-slim'],
) {
  return enableDocker(createState({ seed: 'build-test', files }), { pulled });
}

function build(state: SimState, opts: Partial<BuildOptions> = {}): BuildReport {
  return buildImage(state, { tags: ['app:1'], context: '.', ...opts });
}

const steps = (r: BuildReport) =>
  r.vertices
    .filter((v) => /^\[\d+\/\d+\]/.test(v.name))
    .map((v) => `${v.status} ${v.name.replace(/@sha256:\w+/, '')}`);

describe('buildImage: layers and cache', () => {
  it('numbers only layer steps and caches every step on a rebuild', () => {
    const s = setup();
    const first = build(s);
    expect(first.ok).toBe(true);
    expect(steps(first)).toEqual([
      'done [1/5] FROM docker.io/library/node:24-alpine',
      'done [2/5] WORKDIR /app',
      'done [3/5] COPY package.json .',
      'done [4/5] RUN npm install --omit=dev',
      'done [5/5] COPY server.js .',
    ]);
    const second = build(s);
    expect(steps(second).slice(1)).toEqual([
      'cached [2/5] WORKDIR /app',
      'cached [3/5] COPY package.json .',
      'cached [4/5] RUN npm install --omit=dev',
      'cached [5/5] COPY server.js .',
    ]);
    // Docker 29 gives every build a new image id (fresh attestation), same config.
    expect(second.image!.id).not.toBe(first.image!.id);
    expect(second.image!.configDigest).toBe(first.image!.configDigest);
    expect(findLocalImage(s.docker!, 'app:1')!.id).toBe(second.image!.id);
  });

  it('records which context files each COPY layer copied, cached or not', () => {
    const files = {
      ...HELLO,
      Dockerfile:
        'FROM node:24-alpine\nWORKDIR /app\nCOPY package*.json ./\nCOPY . .\nCMD ["node", "server.js"]\n',
    };
    const s = setup(files);
    const copied = () =>
      findLocalImage(s.docker!, 'app:1')!
        .layers.filter((l) => l.copied)
        .map((l) => l.copied);
    build(s);
    const first = copied();
    expect(first[0]).toEqual(['package.json']);
    expect(first[1]).toContain('server.js');
    build(s);
    expect(copied()).toEqual(first);
  });

  it('rebuilds from the first changed step on', () => {
    const s = setup();
    build(s);
    s.files['server.js'] += '\n// changed\n';
    expect(steps(build(s)).map((x) => x.split(' ')[0])).toEqual([
      'done',
      'cached',
      'cached',
      'cached',
      'done',
    ]);
    s.files['package.json'] = s.files['package.json']!.replace('1.0.0', '1.0.1');
    expect(steps(build(s)).map((x) => x.split(' ')[0])).toEqual(['done', 'cached', 'done', 'done', 'done']);
  });

  it('--no-cache rebuilds everything (except the WORKDIR quirk BuildKit shows)', () => {
    const s = setup();
    build(s);
    const r = build(s, { noCache: true });
    expect(steps(r).map((x) => x.split(' ')[0])).toEqual(['done', 'cached', 'done', 'done', 'done']);
  });

  it('an ENV change before RUN invalidates the RUN step', () => {
    const files = { Dockerfile: 'FROM busybox:1.37\nENV A=1\nRUN echo $A\n' };
    const s = setup(files);
    const first = build(s);
    expect(first.vertices.find((v) => v.name.includes('RUN'))!.logs.map((l) => l.text)).toEqual(['1']);
    expect(steps(build(s))[1]).toMatch(/^cached/);
    s.files.Dockerfile = 'FROM busybox:1.37\nENV A=2\nRUN echo $A\n';
    expect(steps(build(s))[1]).toMatch(/^done/);
  });

  it('shows the FROM-only build as cached and records layer reuse in history', () => {
    const s = setup({ Dockerfile: 'FROM busybox:1.37\nCMD ["echo", "hi"]\n' });
    const r = build(s);
    expect(r.vertices.find((v) => v.name.startsWith('[1/1] FROM'))!.status).toBe('cached');
    expect(r.vertices.some((v) => v.name === '[internal] load build context')).toBe(false);
    const exp = r.vertices.at(-1)!;
    expect(exp.subs.map((x) => x.seconds)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(r.image!.layers.at(-1)!.createdBy).toBe('CMD ["echo" "hi"]');
  });

  it('downloads a base image that is not local yet, once', () => {
    const s = setup(HELLO, []);
    const r = build(s);
    const from = r.vertices.find((v) => v.name.startsWith('[1/5] FROM'))!;
    expect(from.subs.some((x) => /^sha256:\w{64} .* \/ /.test(x.text))).toBe(true);
    expect(from.subs.some((x) => x.text.startsWith('extracting sha256:'))).toBe(true);
    const again = build(s);
    expect(again.vertices.find((v) => v.name.startsWith('[1/5] FROM'))!.subs).toHaveLength(1);
  });

  it('can build FROM a locally built image', () => {
    const s = setup();
    build(s, { tags: ['base:1'] });
    s.files.Dockerfile = 'FROM base:1\nCMD ["node", "server.js"]\n';
    const r = build(s, { tags: ['child:1'] });
    expect(r.ok).toBe(true);
    expect(r.image!.fs['/app/server.js']).toBeDefined();
  });

  it('untagged builds are named moby-dangling and replace nothing', () => {
    const s = setup();
    const r = build(s, { tags: [] });
    expect(r.vertices.at(-1)!.subs.some((x) => x.text.startsWith('naming to moby-dangling@sha256:'))).toBe(
      true,
    );
  });

  it('measures the build context incrementally', () => {
    const s = setup();
    const ctx = (r: BuildReport) =>
      r.vertices.find((v) => v.name === '[internal] load build context')!.subs[0]!.text;
    const a = ctx(build(s));
    const b = ctx(build(s));
    expect(a).not.toBe(b);
    expect(b).toBe('transferring context: 62B');
  });
});

describe('buildImage: filesystem', () => {
  it('COPY . . copies the whole context (minus .dockerignore)', () => {
    const s = setup({
      Dockerfile: 'FROM node:24-alpine\nWORKDIR /app\nCOPY . .\n',
      'server.js': 'x',
      'src/lib/a.js': 'a',
      'node_modules/junk/index.js': 'junk',
      '.dockerignore': 'node_modules\n*.md\n',
      'README.md': '# hi',
    });
    const fs = build(s).image!.fs;
    expect(fs['/app/server.js']!.content).toBe('x');
    expect(fs['/app/server.js']!.source).toBe('server.js');
    expect(fs['/app/src/lib/a.js']).toBeDefined();
    expect(fs['/app/Dockerfile']).toBeDefined();
    expect(fs['/app/node_modules/junk/index.js']).toBeUndefined();
    expect(fs['/app/README.md']).toBeUndefined();
  });

  it('copies several sources, globs and directories', () => {
    const s = setup({
      Dockerfile:
        'FROM node:24-alpine\nWORKDIR /srv\nCOPY a.txt b.txt ./\nCOPY package*.json /pkg/\nCOPY src ./code\nCOPY a.txt renamed.txt\nCOPY conf* /etc/app/\n',
      'a.txt': 'A',
      'b.txt': 'B',
      'package.json': '{}',
      'package-lock.json': '{}',
      'src/index.js': 'i',
      'config/x.yml': 'x',
    });
    const r = build(s);
    expect(r.ok).toBe(true);
    const fs = r.image!.fs;
    expect(
      Object.keys(fs)
        .filter((k) => !k.endsWith('/') && !k.startsWith('/usr'))
        .sort(),
    ).toEqual([
      '/etc/app/config/x.yml',
      '/pkg/package-lock.json',
      '/pkg/package.json',
      '/srv/a.txt',
      '/srv/b.txt',
      '/srv/code/index.js',
      '/srv/renamed.txt',
    ]);
  });

  it('npm install creates node_modules for dependencies (and skips devDependencies with --omit=dev)', () => {
    const s = setup({
      Dockerfile: 'FROM node:24-alpine\nWORKDIR /app\nCOPY package.json .\nRUN npm install --omit=dev\n',
      'package.json': JSON.stringify({
        name: 'shop',
        dependencies: { express: '^5.1.0' },
        devDependencies: { jest: '^30' },
      }),
    });
    const r = build(s);
    const run = r.vertices.find((v) => v.name.includes('RUN'))!;
    expect(run.logs.map((l) => l.text)).toEqual([
      '',
      'added 65 packages, and audited 66 packages in 2s',
      '',
      'found 0 vulnerabilities',
    ]);
    expect(isDir(r.image!.fs, '/app/node_modules/express')).toBe(true);
    expect(isDir(r.image!.fs, '/app/node_modules/jest')).toBe(false);
    expect(r.image!.fs['/app/package-lock.json']).toBeDefined();
  });

  it('npm install without package.json succeeds like real npm (nothing installed, lockfile written)', () => {
    const s = setup({ Dockerfile: 'FROM node:24-alpine\nWORKDIR /app\nRUN npm install\n' });
    const r = build(s);
    expect(r.ok).toBe(true);
    expect(r.vertices.find((v) => v.name.includes('RUN'))!.logs[1]!.text).toMatch(
      /^up to date, audited 1 package in \d+ms$/,
    );
    expect(JSON.parse(r.image!.fs['/app/package-lock.json']!.content).name).toBe('app');
  });

  it('npm ci without a lockfile fails the build with exit code 1', () => {
    const s = setup({
      Dockerfile: 'FROM node:24-alpine\nWORKDIR /app\nCOPY package.json .\nRUN npm ci\n',
      'package.json': '{}',
    });
    const r = build(s);
    expect(r.ok).toBe(false);
    expect(r.error).toBe(
      'failed to build: failed to solve: process "/bin/sh -c npm ci" did not complete successfully: exit code: 1',
    );
    expect(r.errorLines).toEqual([4, 4]);
    const v = r.vertices[r.failedVertex!]!;
    expect(v.status).toBe('error');
    expect(v.logs[0]!.text).toBe('npm error code EUSAGE');
  });

  it('npm run without package.json fails with ENOENT (exit 254)', () => {
    const s = setup({ Dockerfile: 'FROM node:24-alpine\nWORKDIR /app\nRUN npm run build\n' });
    const r = build(s);
    expect(r.error).toMatch(/exit code: 254$/);
    expect(r.vertices[r.failedVertex!]!.logs.map((l) => l.text)).toContain(
      "npm error enoent Could not read package.json: Error: ENOENT: no such file or directory, open '/app/package.json'",
    );
  });

  it('npm run executes the package script and reports missing scripts', () => {
    const pkg = JSON.stringify({ name: 'web', version: '2.0.0', scripts: { build: 'echo building' } });
    const ok = build(
      setup({
        Dockerfile: 'FROM node:24-alpine\nWORKDIR /app\nCOPY package.json .\nRUN npm run build\n',
        'package.json': pkg,
      }),
    );
    expect(ok.vertices.find((v) => v.name.includes('RUN'))!.logs.map((l) => l.text)).toEqual([
      '',
      '> web@2.0.0 build',
      '> echo building',
      '',
      'building',
    ]);
    const missing = build(
      setup({
        Dockerfile: 'FROM node:24-alpine\nWORKDIR /app\nCOPY package.json .\nRUN npm test\n',
        'package.json': pkg,
      }),
    );
    expect(missing.vertices[missing.failedVertex!]!.logs[0]!.text).toBe('npm error Missing script: "test"');
  });

  it('invalid package.json fails npm install with EJSONPARSE', () => {
    const r = build(
      setup({
        Dockerfile: 'FROM node:24-alpine\nWORKDIR /app\nCOPY package.json .\nRUN npm i\n',
        'package.json': '{',
      }),
    );
    expect(r.vertices[r.failedVertex!]!.logs[0]!.text).toBe('npm error code EJSONPARSE');
  });

  it('pip install -r installs packages into site-packages; a missing file fails', () => {
    const ok = build(
      setup({
        Dockerfile:
          'FROM python:3.13-slim\nWORKDIR /app\nCOPY requirements.txt .\nRUN pip install --no-cache-dir -r requirements.txt\n',
        'requirements.txt': '# deps\nflask==3.1.0\nrequests\n',
      }),
    );
    const logs = ok.vertices.find((v) => v.name.includes('RUN'))!.logs.map((l) => l.text);
    expect(logs[0]).toBe('Collecting flask==3.1.0 (from -r requirements.txt (line 2))');
    expect(logs[1]).toBe('Collecting requests (from -r requirements.txt (line 3))');
    expect(logs).toContain('Successfully installed flask-3.1.0 requests-2.32.5');
    expect(isDir(ok.image!.fs, '/usr/local/lib/python3.13/site-packages/flask')).toBe(true);
    const bad = build(setup({ Dockerfile: 'FROM python:3.13-slim\nRUN pip install -r requirements.txt\n' }));
    expect(bad.vertices[bad.failedVertex!]!.logs[0]!.text).toBe(
      "ERROR: Could not open requirements file: [Errno 2] No such file or directory: 'requirements.txt'",
    );
  });

  it('runs simple shell commands in RUN', () => {
    const r = build(
      setup({
        Dockerfile:
          'FROM busybox:1.37\nRUN mkdir -p /data && touch /data/x && cd /data && echo hi > /dev/null; echo "a b"\nRUN false || echo recovered\nRUN cat /etc/missing\n',
      }),
    );
    const v = r.vertices.filter((x) => x.name.includes('RUN'));
    expect(v[0]!.logs.map((l) => l.text)).toEqual(['hi > /dev/null', 'a b']);
    expect(v[1]!.logs.map((l) => l.text)).toEqual(['recovered']);
    expect(v[2]!.status).toBe('error');
    expect(v[2]!.logs[0]!.text).toBe("cat: can't open '/etc/missing': No such file or directory");
    expect(r.errorLines).toEqual([4, 4]);
  });

  it('marks every line of a multi-line instruction in the error excerpt', () => {
    const r = build(setup({ Dockerfile: 'FROM busybox:1.37\nRUN echo a && \\\n    exit 3\n' }));
    expect(r.errorLines).toEqual([2, 3]);
    expect(
      r.error?.endsWith(
        'process "/bin/sh -c echo a &&     exit 3" did not complete successfully: exit code: 3',
      ),
    ).toBe(true);
  });
});

describe('buildImage: metadata', () => {
  it('ENV/EXPOSE/CMD/ENTRYPOINT/LABEL/USER/STOPSIGNAL/VOLUME only change config and history', () => {
    const r = build(
      setup({
        Dockerfile:
          'FROM node:24-alpine\nENV A=1 B="two words"\nENV C $A\nEXPOSE 3000 53/udp\nLABEL team=web\nUSER node\nSTOPSIGNAL SIGINT\nVOLUME /data\nMAINTAINER me\nENTRYPOINT ["node"]\n',
      }),
    );
    const c = r.image!.config;
    expect(c.env).toContain('B=two words');
    expect(c.env).toContain('C=1');
    expect(c.exposedPorts).toEqual(['3000/tcp', '53/udp']);
    expect(c.labels).toEqual({ team: 'web' });
    expect(c.user).toBe('node');
    expect(c.stopSignal).toBe('SIGINT');
    // ENTRYPOINT resets the CMD inherited from the base image.
    expect(c.entrypoint).toEqual(['node']);
    expect(c.cmd).toBeUndefined();
    expect(r.image!.layers.slice(-9).map((l) => l.createdBy)).toEqual([
      'ENV A=1 B=two words',
      'ENV C=1',
      'EXPOSE 3000/tcp 53/udp',
      'LABEL team=web',
      'USER node',
      'STOPSIGNAL SIGINT',
      'VOLUME [/data]',
      'MAINTAINER me',
      'ENTRYPOINT ["node"]',
    ]);
    expect(r.warnings.map((w) => w.rule)).toEqual(['LegacyKeyValueFormat', 'MaintainerDeprecated']);
  });

  it('keeps a CMD set before ENTRYPOINT in the same Dockerfile; shell form wraps in /bin/sh -c', () => {
    const r = build(setup({ Dockerfile: 'FROM node:24-alpine\nCMD server.js\nENTRYPOINT ["node"]\n' }));
    expect(r.image!.config.cmd).toEqual(['/bin/sh', '-c', 'server.js']);
  });
});

describe('buildImage: errors', () => {
  it('reports a missing Dockerfile', () => {
    const r = build(setup(), { file: 'Dockerfile.missing' });
    expect(r.ok).toBe(false);
    expect(r.vertices[0]!.name).toBe('[internal] load build definition from Dockerfile.missing');
    expect(r.vertices[0]!.subs[0]!.text).toBe('transferring dockerfile: 2B');
    expect(r.error).toBe(
      'failed to build: failed to solve: failed to read dockerfile: open Dockerfile.missing: no such file or directory',
    );
  });

  it('reports parse errors with the line', () => {
    const r = build(setup({ Dockerfile: 'FROM node:24-alpine\nWORKDIR /app\nCOPPY . .\n' }));
    expect(r.error).toBe(
      'failed to build: failed to solve: dockerfile parse error on line 3: unknown instruction: COPPY (did you mean copy?)',
    );
    expect(r.errorLines).toEqual([3, 3]);
    const empty = build(setup({ Dockerfile: '# nothing\n' }));
    expect(empty.error).toBe('failed to build: failed to solve: the Dockerfile cannot be empty');
    expect(empty.errorLines).toBeUndefined();
  });

  it('requires FROM first', () => {
    const r = build(setup({ Dockerfile: 'WORKDIR /app\nFROM node:24-alpine\n' }));
    expect(r.error).toBe('failed to build: failed to solve: no build stage in current context');
  });

  it('flags unsupported features instead of faking them', () => {
    expect(build(setup({ Dockerfile: 'ARG V=1\nFROM node:24-alpine\n' })).unsupported).toBe(
      'the ARG instruction',
    );
    expect(build(setup({ Dockerfile: 'FROM node:24-alpine AS b\nFROM busybox:1.37\n' })).unsupported).toBe(
      'multi-stage builds',
    );
    expect(build(setup({ Dockerfile: 'FROM node:24-alpine\nCOPY --from=b /x /y\n' })).unsupported).toMatch(
      /COPY --from/,
    );
  });

  it('reports unknown base images and tags', () => {
    const repo = build(setup({ Dockerfile: 'FROM nodee:24\n' }));
    expect(repo.error).toBe(
      'failed to build: failed to solve: nodee:24: failed to resolve source metadata for docker.io/library/nodee:24: pull access denied, repository does not exist or may require authorization: server message: insufficient_scope: authorization failed',
    );
    expect(repo.vertices[repo.failedVertex!]!.name).toBe(
      '[internal] load metadata for docker.io/library/nodee:24',
    );
    const tag = build(setup({ Dockerfile: 'FROM node:99\n' }));
    expect(tag.error).toBe(
      'failed to build: failed to solve: node:99: failed to resolve source metadata for docker.io/library/node:99: docker.io/library/node:99: not found',
    );
    const bad = build(setup({ Dockerfile: 'FROM Node:24\n' }));
    expect(bad.error).toMatch(
      /failed to parse stage name "Node:24": invalid reference format: repository name \(library\/Node\) must be lowercase/,
    );
  });

  it('reports COPY sources that are missing and bad destinations', () => {
    const missing = build(setup({ Dockerfile: 'FROM node:24-alpine\nCOPY nope.json .\n' }));
    expect(missing.error).toMatch(
      /^failed to build: failed to solve: failed to compute cache key: failed to calculate checksum of ref \S+::\S+: "\/nope.json": not found$/,
    );
    const dest = build(
      setup({ ...HELLO, Dockerfile: 'FROM node:24-alpine\nCOPY package.json server.js /app\n' }),
    );
    expect(dest.error).toBe(
      'failed to build: failed to solve: When using COPY with more than one source file, the destination must be a directory and end with a /',
    );
  });

  it('validates tags and the context path', () => {
    expect(build(setup(), { tags: ['Hello'] }).error).toBe(
      'failed to build: invalid tag "Hello": repository name must be lowercase',
    );
    expect(build(setup(), { tags: ['a b'] }).error).toBe(
      'failed to build: invalid tag "a b": invalid reference format',
    );
    expect(build(setup(), { context: 'nope' }).error).toBe(
      'failed to build: unable to prepare context: path "nope" not found',
    );
  });

  it('builds from a sub-directory context', () => {
    const s = setup({
      'web/Dockerfile': 'FROM busybox:1.37\nCOPY index.html /www/\n',
      'web/index.html': 'hi',
    });
    const r = build(s, { context: 'web' });
    expect(r.ok).toBe(true);
    expect(r.image!.fs['/www/index.html']!.content).toBe('hi');
  });
});

describe('contextFiles', () => {
  it('applies .dockerignore patterns including negation', () => {
    const files = contextFiles(
      {
        'a.log': '',
        'keep.log': '',
        'src/x.js': '',
        'src/y.test.js': '',
        '.dockerignore': '*.log\n!keep.log\n**/*.test.js\n',
      },
      '.',
    );
    expect(Object.keys(files).sort()).toEqual(['.dockerignore', 'keep.log', 'src/x.js']);
  });
});
