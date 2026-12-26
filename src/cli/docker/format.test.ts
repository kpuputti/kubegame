import type { BuildReport } from '../../sim/docker/build';
import type { DockerContainer } from '../../sim/docker/types';
import { renderBuildError, renderPlain, renderTty } from './buildOutput';
import { commandCell, dockerTable, ellipsis, portsCell, statusCell } from './format';

const container = (over: Partial<DockerContainer>): DockerContainer => ({
  id: 'a'.repeat(64),
  name: 'web',
  image: 'nginx:1.27',
  imageId: 'b'.repeat(64),
  argv: ['nginx'],
  created: 0,
  state: 'running',
  startedAt: 0,
  ports: [],
  exposedPorts: [],
  env: [],
  logs: [],
  behaviour: { startupLogs: [] },
  detached: true,
  autoRemove: false,
  ...over,
});

describe('table cells', () => {
  it('pads columns like docker/cli', () => {
    expect(
      dockerTable([
        ['A', 'B'],
        ['long value', 'x'],
      ]),
    ).toBe('A            B\nlong value   x');
  });

  it('truncates with an ellipsis and quotes commands', () => {
    expect(ellipsis('abc', 5)).toBe('abc');
    expect(ellipsis('abcdef', 5)).toBe('abcd…');
    expect(commandCell(['docker-entrypoint.sh', 'node', 'server.js'], true)).toBe('"docker-entrypoint.s…"');
    expect(commandCell(['/docker-entrypoint.sh', 'nginx', '-g', 'daemon off;'], false)).toBe(
      `"/docker-entrypoint.sh nginx -g 'daemon off;'"`,
    );
  });

  it('shows ports only for running containers, with IPv6 twins and unpublished exposed ports', () => {
    const c = container({
      ports: [
        { hostIp: '0.0.0.0', hostPort: 8080, containerPort: 80, protocol: 'tcp' },
        { hostIp: '127.0.0.1', hostPort: 9000, containerPort: 9000, protocol: 'tcp' },
      ],
      exposedPorts: ['80/tcp', '443/tcp'],
    });
    expect(portsCell(c)).toBe('0.0.0.0:8080->80/tcp, [::]:8080->80/tcp, 127.0.0.1:9000->9000/tcp, 443/tcp');
    expect(portsCell({ ...c, state: 'exited' })).toBe('');
  });

  it('formats status', () => {
    expect(statusCell(container({ state: 'created' }), 10)).toBe('Created');
    expect(statusCell(container({ startedAt: 0 }), 5)).toBe('Up 5 seconds');
    expect(statusCell(container({ state: 'exited', exitCode: 137, finishedAt: 0 }), 120)).toBe(
      'Exited (137) 2 minutes ago',
    );
  });
});

const base: BuildReport = {
  ok: true,
  vertices: [
    {
      name: '[internal] load build definition from Dockerfile',
      status: 'done',
      seconds: 0,
      subs: [{ text: 'transferring dockerfile: 149B' }],
      logs: [],
    },
    { name: '[2/2] RUN echo hi', status: 'done', seconds: 0.3, subs: [], logs: [{ at: 0.2, text: 'hi' }] },
  ],
  warnings: [],
  dockerfileName: 'Dockerfile',
  dockerfileText: 'FROM busybox:1.37\nRUN echo hi\n',
  totalSeconds: 0.5,
  totalVertices: 2,
};

describe('build output', () => {
  it('renders plain progress', () => {
    const out = renderPlain(base);
    expect(out).toBe(
      [
        '#0 building with "default" instance using docker driver',
        '',
        '#1 [internal] load build definition from Dockerfile',
        '#1 transferring dockerfile: 149B done',
        '#1 DONE 0.0s',
        '',
        '#2 [2/2] RUN echo hi',
        '#2 0.200 hi',
        '#2 DONE 0.3s',
      ].join('\n'),
    );
  });

  it('renders the TTY final frame at 80 columns, cutting long names', () => {
    const long = { ...base, vertices: [{ ...base.vertices[1]!, name: `[2/2] RUN ${'x'.repeat(100)}` }] };
    const lines = renderTty(long).split('\n');
    expect(lines[0]).toMatch(/^\[\+\] Building 0\.5s \(1\/1\) FINISHED {2,}docker:default$/);
    expect(lines.every((l) => l.length === 80)).toBe(true);
    expect(lines[1]!.endsWith(' 0.3s')).toBe(true);
  });

  it('renders warnings and errors', () => {
    const failed: BuildReport = {
      ...base,
      ok: false,
      vertices: [{ ...base.vertices[1]!, status: 'error', error: 'exit code: 1' }],
      warnings: [
        {
          rule: 'JSONArgsRecommended',
          message: 'JSON arguments recommended for CMD to prevent unintended behavior related to OS signals',
          line: 2,
        },
      ],
      failedVertex: 0,
      errorLines: [2, 2],
      error:
        'failed to build: failed to solve: process "/bin/sh -c echo hi" did not complete successfully: exit code: 1',
      totalVertices: 3,
    };
    expect(renderTty(failed)).toContain('(1/3) FINISHED');
    expect(renderTty(failed)).toContain(' => ERROR [2/2] RUN echo hi');
    expect(renderPlain(failed)).toContain(' 1 warning found (use docker --debug to expand):');
    expect(renderPlain(failed)).toContain(' - JSONArgsRecommended: JSON arguments recommended for CMD');
    const err = renderBuildError(failed);
    expect(err).toContain(' > [2/2] RUN echo hi:\n0.200 hi\n------');
    expect(err).toContain('   2 | >>> RUN echo hi');
    expect(err.split('\n').at(-1)).toBe(
      'ERROR: failed to build: failed to solve: process "/bin/sh -c echo hi" did not complete successfully: exit code: 1',
    );
  });
});
