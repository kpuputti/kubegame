import { describe, expect, it } from 'vitest';
import { enableDocker } from '../sim/docker/setup';
import { createState } from '../sim/state';
import type { SimState } from '../sim/types';
import { commonPrefix, complete } from './complete';
import { runCommand, WORKDIR } from './run';
import type { CommandContext } from './types';

const FILES = {
  'deploy.yaml': 'kind: Deployment\n',
  'k8s/service.yaml': 'kind: Service\n',
  'k8s/pod.yaml': 'kind: Pod\n',
  '.dockerignore': 'node_modules\n',
  Dockerfile: 'FROM nginx:1.27\n',
};

function text(r: ReturnType<typeof runCommand>, stream: 'out' | 'err' = 'out'): string {
  return r.output
    .filter((o) => o.stream === stream)
    .map((o) => o.text)
    .join('\n');
}

function ctx(
  state: SimState = createState({ seed: 'router', files: FILES }),
  enabled?: CommandContext['enabled'],
) {
  return { state, ...(enabled ? { enabled } : {}) };
}

describe('runCommand', () => {
  it('routes kubectl and docker and keeps state', () => {
    const c = ctx(enableDocker(createState({ seed: 'router', files: FILES })));
    const r = runCommand('kubectl create deployment web --image=nginx:1.27', c);
    expect(text(r)).toBe('deployment.apps/web created');
    const r2 = runCommand('kubectl get deployments', { state: r.state });
    expect(text(r2)).toMatch(/^NAME\s+READY/);
    expect(runCommand('docker ps', c).exitCode).toBe(0);
  });

  it('gates commands per lesson', () => {
    expect(text(runCommand('kubectl get pods', ctx(undefined, { kubectl: false })), 'err')).toBe(
      'kubegame: kubectl is not available in this lesson.',
    );
    expect(text(runCommand('docker ps', ctx()), 'err')).toBe(
      'kubegame: docker is not available in this lesson.',
    );
  });

  it('explains unknown commands and unsupported shell syntax', () => {
    const r = runCommand('vim deploy.yaml', ctx());
    expect(r.exitCode).toBe(127);
    expect(text(r, 'err')).toBe('kubegame: vim: command not found. Type `help` to see what you can run.');
    expect(text(runCommand('kubectl get pods | grep web', ctx()), 'err')).toMatch(
      /^kubegame: Pipes \(\|\) is not supported/,
    );
    expect(text(runCommand('cat a > b', ctx()), 'err')).toMatch(/Redirection/);
    expect(text(runCommand('echo $(date)', ctx()), 'err')).toMatch(/Command substitution/);
    expect(text(runCommand("echo 'unterminated", ctx()), 'err')).toBe(
      "kubegame: unexpected EOF while looking for matching `''",
    );
  });

  it('does not mistake quoted operators for shell syntax', () => {
    const r = runCommand(`echo 'a | b; c > d'`, ctx());
    expect(text(r)).toBe('a | b; c > d');
  });

  it('ignores blank lines and comments', () => {
    expect(runCommand('   ', ctx()).output).toEqual([]);
    expect(runCommand('# just a note', ctx()).output).toEqual([]);
  });
});

describe('builtins', () => {
  it('pwd, echo, clear, help', () => {
    expect(text(runCommand('pwd', ctx()))).toBe(WORKDIR);
    expect(text(runCommand('echo "hello   world" again', ctx()))).toBe('hello   world again');
    expect(runCommand('clear', ctx()).clear).toBe(true);
    const help = text(runCommand('help', ctx()));
    expect(help).toContain('kubectl ...');
    expect(help).not.toContain('docker ...');
    expect(text(runCommand('help', ctx(enableDocker(createState()))))).toContain('docker ...');
  });

  it('ls lists the workspace like ls does', () => {
    expect(text(runCommand('ls', ctx()))).toBe('deploy.yaml  Dockerfile  k8s');
    expect(text(runCommand('ls -a', ctx()))).toBe('.  ..  deploy.yaml  Dockerfile  .dockerignore  k8s');
    expect(text(runCommand('ls k8s/', ctx()))).toBe('pod.yaml  service.yaml');
    expect(text(runCommand(`ls ${WORKDIR}/k8s`, ctx()))).toBe('pod.yaml  service.yaml');
    expect(text(runCommand('ls deploy.yaml', ctx()))).toBe('deploy.yaml');
    const missing = runCommand('ls nope', ctx());
    expect(missing.exitCode).toBe(2);
    expect(text(missing, 'err')).toBe("ls: cannot access 'nope': No such file or directory");
    expect(text(runCommand('ls -l', ctx()), 'err')).toBe(
      'kubegame: ls -l is not supported in this simulator.',
    );
  });

  it('cat prints files and real errors', () => {
    expect(text(runCommand('cat deploy.yaml', ctx()))).toBe('kind: Deployment');
    expect(text(runCommand('cat ./k8s/../deploy.yaml', ctx()))).toBe('kind: Deployment');
    expect(text(runCommand('cat k8s', ctx()), 'err')).toBe('cat: k8s: Is a directory');
    const r = runCommand('cat nope.yaml', ctx());
    expect(r.exitCode).toBe(1);
    expect(text(r, 'err')).toBe('cat: nope.yaml: No such file or directory');
  });

  it('curl reaches published Docker ports only', () => {
    const noDocker = runCommand('curl localhost:8080', ctx());
    expect(noDocker.exitCode).toBe(7);
    expect(text(noDocker, 'err')).toBe(
      'curl: (7) Failed to connect to localhost port 8080 after 0 ms: Could not connect to server',
    );
    let state = enableDocker(createState({ seed: 'curl' }), { pulled: ['nginx:1.27'] });
    state = runCommand('docker run -d -p 8080:80 nginx:1.27', { state }).state;
    const ok = runCommand('curl -s http://localhost:8080', { state });
    expect(text(ok)).toContain('Welcome to nginx!');
    expect(text(runCommand('curl -X POST localhost:8080', { state }), 'err')).toMatch(
      /curl -X is not supported/,
    );
    expect(runCommand('curl', { state }).exitCode).toBe(2);
  });
});

describe('complete', () => {
  const c = () => {
    let state = createState({ seed: 'complete', files: FILES });
    state = runCommand('kubectl create deployment web --image=nginx:1.27', { state }).state;
    state = runCommand('kubectl create deployment api --image=nginx:1.27', { state }).state;
    return { state };
  };
  const cands = (line: string, context: CommandContext = c()) => complete(line, context).candidates;

  it('completes commands', () => {
    expect(cands('')).toContain('kubectl');
    expect(cands('')).not.toContain('docker');
    expect(cands('ku')).toEqual(['kubectl']);
    expect(cands('kubectl ge')).toEqual(['get']);
    expect(cands('kubectl rollout ')).toEqual(['history', 'pause', 'restart', 'resume', 'status', 'undo']);
  });

  it('completes resource types and names', () => {
    expect(cands('kubectl get dep')).toEqual(['deployments']);
    expect(cands('kubectl get deployments ')).toEqual(['api', 'web']);
    expect(cands('kubectl describe deploy w')).toEqual(['web']);
    expect(cands('kubectl rollout status deployment/')).toEqual(['deployment/api', 'deployment/web']);
    expect(cands('kubectl -n default get deployments a')).toEqual(['api']);
    expect(cands('kubectl logs ')).toHaveLength(2);
  });

  it('completes flags and flag values', () => {
    expect(cands('kubectl get pods --sh')).toEqual(['--show-labels']);
    expect(cands('kubectl get pods -o ')).toEqual(['json', 'name', 'wide', 'yaml']);
    expect(cands('kubectl run x --restart=N')).toEqual([]);
    expect(cands('kubectl run x --restart ')).toEqual(['Always', 'Never', 'OnFailure']);
  });

  it('completes workspace paths', () => {
    const r = complete('kubectl apply -f k', c());
    expect(r.candidates).toEqual(['k8s/']);
    expect(r.start).toBe('kubectl apply -f '.length);
    expect(cands('kubectl apply -f k8s/')).toEqual(['k8s/pod.yaml', 'k8s/service.yaml']);
    expect(cands('cat D')).toEqual(['Dockerfile']);
  });

  it('completes docker images and containers', () => {
    let state = enableDocker(createState({ seed: 'dc', files: FILES }), {
      pulled: ['nginx:1.27', 'busybox:1.37'],
    });
    state = runCommand('docker run -d --name webby -p 8080:80 nginx:1.27', { state }).state;
    expect(cands('', { state })).toContain('docker');
    expect(cands('docker r', { state })).toEqual(['rm', 'run']);
    expect(cands('docker run -d nginx', { state })).toEqual(['nginx:1.27']);
    expect(cands('docker stop ', { state })).toEqual(['webby']);
    expect(cands('docker rm -f w', { state })).toEqual(['webby']);
    expect(cands('docker build -t app:1 ', { state })).toEqual(['.', 'k8s/']);
  });

  it('finds the common prefix', () => {
    expect(commonPrefix(['deployment/api', 'deployment/web'])).toBe('deployment/');
    expect(commonPrefix([])).toBe('');
  });
});
