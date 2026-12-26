import { createState } from '../state';
import { findLocalImage } from './localImages';
import { DEFAULT_PROGRAMS, resolveProcess, type ProcessResult } from './programs';
import { enableDocker } from './setup';
import type { DockerBehaviour, DockerFs, DockerImage, ProgramSpec } from './types';

const state = enableDocker(createState(), {
  pulled: ['node:24-alpine', 'node:24', 'python:3.13-slim', 'nginx:1.27', 'busybox:1.37', 'registry:2'],
});

const ID = 'c0ffee1234567890'.padEnd(64, '0');

function image(ref: string, fs: DockerFs = {}, workdir = '/app'): DockerImage {
  const base = structuredClone(findLocalImage(state.docker!, ref)!);
  return { ...base, fs: { ...base.fs, ...fs }, config: { ...base.config, workdir } };
}

function run(
  img: DockerImage,
  argv: string[],
  opts: { env?: string[]; programs?: Record<string, ProgramSpec> } = {},
): ProcessResult {
  return resolveProcess(argv, {
    image: img,
    env: [...img.config.env, ...(opts.env ?? [])],
    programs: opts.programs ?? DEFAULT_PROGRAMS,
    containerId: ID,
    time: 65,
  });
}

function ok(r: ProcessResult): DockerBehaviour {
  if (!r.ok) throw new Error(r.error);
  return r.behaviour;
}

const HELLO_JS = "const greeting = process.env.GREETING || 'hello from the container';\n";

describe('node apps', () => {
  it('runs the hello program through docker-entrypoint.sh with env placeholders', () => {
    const img = image('node:24-alpine', { '/app/server.js': { content: HELLO_JS, source: 'server.js' } });
    const b = ok(run(img, ['docker-entrypoint.sh', 'node', 'server.js'], { env: ['PORT=8080'] }));
    expect(b.startupLogs).toEqual(['listening on port 8080']);
    expect(b.listensOn).toEqual([8080]);
    expect(b.response).toBe('hello from the container\n');
    expect(b.ignoresSigterm).toBe(true);
    const greet = ok(run(img, ['docker-entrypoint.sh', 'node', 'server.js'], { env: ['GREETING=hej'] }));
    expect(greet.response).toBe('hej\n');
    expect(greet.listensOn).toEqual([3000]);
  });

  it('exits at once with the configured error when a required env var is missing', () => {
    const img = image('node:24-alpine', { '/app/server.js': { content: HELLO_JS, source: 'server.js' } });
    const programs: Record<string, ProgramSpec> = {
      'server.js': {
        startupLogs: ['listening on port ${PORT:-3000}'],
        listen: ['${PORT:-3000}'],
        requiresEnv: [{ name: 'PLANTS_DB', logs: ['error: PLANTS_DB is not set'] }],
      },
    };
    const crash = ok(run(img, ['node', 'server.js'], { programs }));
    expect(crash).toMatchObject({
      startupLogs: ['error: PLANTS_DB is not set'],
      exitAfterSeconds: 0,
      exitCode: 1,
      logStream: 'err',
    });
    const fine = ok(run(img, ['node', 'server.js'], { programs, env: ['PLANTS_DB=/data/plants.db'] }));
    expect(fine.startupLogs).toEqual(['listening on port 3000']);
    expect(fine.exitAfterSeconds).toBeUndefined();
  });

  it('the node entrypoint prepends node for scripts and flags', () => {
    const img = image('node:24-alpine', { '/app/server.js': { content: HELLO_JS } });
    expect(ok(run(img, ['docker-entrypoint.sh', 'server.js'])).startupLogs).toEqual([
      'listening on port 3000',
    ]);
    expect(ok(run(img, ['docker-entrypoint.sh', '--version'])).startupLogs).toEqual(['v24.24.0']);
    expect(ok(run(img, ['docker-entrypoint.sh'])).exitAfterSeconds).toBe(0);
    expect(ok(run(img, ['docker-entrypoint.sh', 'ls'])).startupLogs).toEqual(['server.js']);
  });

  it('crashes like node when the script is missing', () => {
    const b = ok(run(image('node:24-alpine'), ['node', 'server.js']));
    expect(b.exitCode).toBe(1);
    expect(b.exitAfterSeconds).toBe(0);
    expect(b.logStream).toBe('err');
    expect(b.startupLogs).toContain("Error: Cannot find module '/app/server.js'");
    expect(b.startupLogs).toContain('  requireStack: []');
    expect(b.startupLogs.at(-1)).toBe('Node.js v24.24.0');
  });

  it('crashes when a required module is not installed, and runs once it is', () => {
    const programs = { 'server.js': { requires: ['express'], startupLogs: ['ready'] } };
    const missing = ok(
      run(image('node:24-alpine', { '/app/server.js': { content: '' } }), ['node', 'server.js'], {
        programs,
      }),
    );
    expect(missing.exitCode).toBe(1);
    expect(missing.startupLogs).toContain("Error: Cannot find module 'express'");
    expect(missing.startupLogs).toContain('- /app/server.js');
    expect(missing.startupLogs).toContain("  requireStack: [ '/app/server.js' ]");
    const installed = image('node:24-alpine', {
      '/app/server.js': { content: '' },
      '/app/node_modules/express/package.json': { content: '{}' },
    });
    expect(ok(run(installed, ['node', 'server.js'], { programs })).startupLogs).toEqual(['ready']);
  });

  it('finds programs by absolute path or build-context source', () => {
    const programs = { '/srv/main.js': { startupLogs: ['abs'] }, 'src/app.js': { startupLogs: ['ctx'] } };
    const img = image(
      'node:24-alpine',
      { '/srv/main.js': { content: '' }, '/app/dist/app.js': { content: '', source: 'src/app.js' } },
      '/app',
    );
    expect(ok(run(img, ['node', '/srv/main.js'], { programs })).startupLogs).toEqual(['abs']);
    expect(ok(run(img, ['node', 'dist/app'], { programs })).startupLogs).toEqual(['ctx']);
  });

  it('guesses servers vs scripts when no program is configured', () => {
    const img = image('node:24-alpine', {
      '/app/srv.js': { content: 'http.createServer(h).listen(80)' },
      '/app/job.js': { content: 'console.log(1)' },
    });
    expect(ok(run(img, ['node', 'srv.js'], { programs: {} })).exitAfterSeconds).toBeUndefined();
    expect(ok(run(img, ['node', 'job.js'], { programs: {} })).exitAfterSeconds).toBe(0);
    expect(ok(run(img, ['node', '-e', 'console.log(1)'])).exitAfterSeconds).toBe(0);
  });

  it("npm start runs the start script (or node server.js) with npm's header", () => {
    const pkg = JSON.stringify({ name: 'hello', version: '1.0.0', scripts: { start: 'node server.js' } });
    const img = image('node:24-alpine', {
      '/app/package.json': { content: pkg },
      '/app/server.js': { content: HELLO_JS },
    });
    const b = ok(run(img, ['docker-entrypoint.sh', 'npm', 'start']));
    expect(b.startupLogs).toEqual([
      '',
      '> hello@1.0.0 start',
      '> node server.js',
      '',
      'listening on port 3000',
    ]);
    expect(b.ignoresSigterm).toBe(false);
    expect(b.stopExitCode).toBe(143);
    const noScript = image('node:24-alpine', {
      '/app/package.json': { content: '{"name":"x","version":"1.0.0"}' },
      '/app/server.js': { content: HELLO_JS },
    });
    expect(ok(run(noScript, ['npm', 'start'])).startupLogs[2]).toBe('> node server.js');
    const missing = ok(run(noScript, ['npm', 'run', 'dev']));
    expect(missing.startupLogs[0]).toBe('npm error Missing script: "dev"');
    expect(missing.exitCode).toBe(1);
    const noPkg = ok(run(image('node:24-alpine'), ['npm', 'start']));
    expect(noPkg.exitCode).toBe(254);
    expect(noPkg.startupLogs[0]).toBe('npm error code ENOENT');
    expect(ok(run(image('node:24-alpine'), ['npm', '--version'])).exitAfterSeconds).toBe(0);
  });
});

describe('python apps', () => {
  it('fails like python when the script is missing', () => {
    const b = ok(run(image('python:3.13-slim'), ['python', 'app.py']));
    expect(b.startupLogs).toEqual([
      "python: can't open file '/app/app.py': [Errno 2] No such file or directory",
    ]);
    expect(b.exitCode).toBe(2);
    expect(ok(run(image('python:3.13-slim'), ['python3', 'x.py'])).startupLogs[0]).toMatch(
      /^python3: can't open file/,
    );
  });

  it('raises ModuleNotFoundError for missing packages', () => {
    const programs = {
      'app.py': { requires: ['flask'], startupLogs: ['running'], listen: [5000], response: 'ok' },
    };
    const src = 'import os\nfrom flask import Flask\n';
    const b = ok(
      run(image('python:3.13-slim', { '/app/app.py': { content: src } }), ['python', 'app.py'], { programs }),
    );
    expect(b.startupLogs).toEqual([
      'Traceback (most recent call last):',
      '  File "/app/app.py", line 2, in <module>',
      '    from flask import Flask',
      "ModuleNotFoundError: No module named 'flask'",
    ]);
    const installed = image('python:3.13-slim', {
      '/app/app.py': { content: src },
      '/usr/local/lib/python3.13/site-packages/flask/__init__.py': { content: '' },
    });
    expect(ok(run(installed, ['python', 'app.py'], { programs })).listensOn).toEqual([5000]);
  });

  it('serves files with python -m http.server', () => {
    const b = ok(run(image('python:3.13-slim'), ['python3', '-m', 'http.server', '9000']));
    expect(b.listensOn).toEqual([9000]);
    expect(b.staticRoot).toBe('/app');
    expect(ok(run(image('python:3.13-slim'), ['python3', '--version'])).startupLogs).toEqual([
      'Python 3.13.9',
    ]);
    expect(ok(run(image('python:3.13-slim'), ['python3'])).exitAfterSeconds).toBe(0);
    expect(ok(run(image('python:3.13-slim'), ['python3', '-c', 'print(1)'])).exitAfterSeconds).toBe(0);
    expect(ok(run(image('python:3.13-slim'), ['python3', '-m', 'venv', 'x'])).exitAfterSeconds).toBe(0);
    const guess = image('python:3.13-slim', { '/app/a.py': { content: 'app.run(host="0.0.0.0")' } });
    expect(ok(run(guess, ['python', 'a.py'], { programs: {} })).exitAfterSeconds).toBeUndefined();
  });
});

describe('shells, utilities and wrappers', () => {
  it('interprets sh -c one-liners', () => {
    const b = ok(run(image('busybox:1.37'), ['sh', '-c', "echo 'start'; sleep 2; echo done; exit 4"]));
    expect(b.startupLogs).toEqual(['start']);
    expect(b.exitLogs).toEqual(['done']);
    expect(b.exitAfterSeconds).toBe(2);
    expect(b.exitCode).toBe(4);
    expect(ok(run(image('busybox:1.37'), ['sh'])).exitAfterSeconds).toBe(0);
    expect(ok(run(image('busybox:1.37'), ['echo', 'hello', 'world'])).startupLogs).toEqual(['hello world']);
    expect(ok(run(image('busybox:1.37'), ['printenv', 'HOSTNAME'])).startupLogs).toEqual(['c0ffee123456']);
  });

  it('sh -c around a node command keeps the shell as PID 1 (ignores SIGTERM) unless it execs', () => {
    const img = image('node:24-alpine', {
      '/app/package.json': { content: '{"name":"a","version":"1.0.0","scripts":{"start":"node server.js"}}' },
      '/app/server.js': { content: HELLO_JS },
    });
    expect(ok(run(img, ['/bin/sh', '-c', 'npm start'])).ignoresSigterm).toBe(true);
    expect(ok(run(img, ['/bin/sh', '-c', 'exec npm start'])).ignoresSigterm).toBe(false);
  });

  it('runs small utilities against the image filesystem', () => {
    const img = image('busybox:1.37', {
      '/app/a.txt': { content: 'line1\nline2\n' },
      '/app/.hidden': { content: '' },
    });
    expect(ok(run(img, ['ls'])).startupLogs).toEqual(['a.txt']);
    expect(ok(run(img, ['ls', '-a'])).startupLogs).toEqual(['.hidden', 'a.txt']);
    expect(ok(run(img, ['ls', 'a.txt'])).startupLogs).toEqual(['a.txt']);
    expect(ok(run(img, ['ls', '/nope'])).startupLogs).toEqual(['ls: /nope: No such file or directory']);
    expect(ok(run(image('node:24'), ['ls', '/nope'])).startupLogs).toEqual([
      "ls: cannot access '/nope': No such file or directory",
    ]);
    expect(ok(run(img, ['cat', 'a.txt'])).startupLogs).toEqual(['line1', 'line2']);
    expect(ok(run(img, ['cat', 'b.txt'])).startupLogs).toEqual([
      "cat: can't open 'b.txt': No such file or directory",
    ]);
    expect(ok(run(image('node:24'), ['cat', 'b.txt'])).startupLogs).toEqual([
      'cat: b.txt: No such file or directory',
    ]);
    expect(ok(run(img, ['pwd'])).startupLogs).toEqual(['/app']);
    expect(ok(run(img, ['whoami'])).startupLogs).toEqual(['root']);
    expect(ok(run(img, ['id'])).startupLogs).toEqual(['uid=0(root) gid=0(root) groups=0(root)']);
    expect(ok(run(img, ['hostname'])).startupLogs).toEqual(['c0ffee123456']);
    expect(ok(run(img, ['uname'])).startupLogs).toEqual(['Linux']);
    expect(ok(run(img, ['uname', '-m'])).startupLogs).toEqual(['aarch64']);
    expect(ok(run(img, ['uname', '-r'])).startupLogs).toEqual(['6.8.0-generic']);
    expect(ok(run(img, ['uname', '-a'])).startupLogs[0]).toMatch(/^Linux c0ffee123456 /);
    expect(ok(run(img, ['date'])).startupLogs).toEqual(['Mon Mar  2 09:01:05 UTC 2026']);
    expect(ok(run(img, ['tail', '-f', '/dev/null'])).exitAfterSeconds).toBeUndefined();
  });

  it('runs shell scripts from the image', () => {
    const img = image('busybox:1.37', { '/app/start.sh': { content: '#!/bin/sh\necho starting\nexit 2\n' } });
    const b = ok(run(img, ['./start.sh']));
    expect(b.startupLogs).toEqual(['starting']);
    expect(b.exitCode).toBe(2);
  });

  it('fails like runc when the executable does not exist', () => {
    const r = run(image('busybox:1.37'), ['nope']);
    expect(r).toEqual({
      ok: false,
      exitCode: 127,
      error:
        'failed to create task for container: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: error during container init: exec: "nope": executable file not found in $PATH',
    });
    const path = run(image('busybox:1.37'), ['./missing.sh']);
    expect(!path.ok && path.error).toMatch(
      /exec: "\.\/missing\.sh": stat \.\/missing\.sh: no such file or directory$/,
    );
    expect(ok(run(image('node:24-alpine'), ['/usr/local/bin/node', '--version'])).startupLogs).toEqual([
      'v24.24.0',
    ]);
  });

  it('uses the image behaviour for nginx and registry entrypoints', () => {
    const nginx = image('nginx:1.27', {}, '/');
    expect(ok(run(nginx, ['/docker-entrypoint.sh', 'nginx', '-g', 'daemon off;'])).listensOn).toEqual([80]);
    expect(ok(run(nginx, ['/docker-entrypoint.sh', 'echo', 'hi'])).startupLogs).toEqual(['hi']);
    expect(ok(run(nginx, ['nginx'])).serverName).toBe('nginx/1.27.5');
    const reg = image('registry:2', {}, '/');
    expect(ok(run(reg, ['/entrypoint.sh', '/etc/docker/registry/config.yml'])).registryApi).toBe(true);
    expect(ok(run(reg, ['/entrypoint.sh', 'echo', 'x'])).startupLogs).toEqual(['x']);
    expect(ok(run(reg, ['registry', 'serve'])).registryApi).toBe(true);
    expect(ok(run(reg, [])).exitAfterSeconds).toBe(0);
  });
});
