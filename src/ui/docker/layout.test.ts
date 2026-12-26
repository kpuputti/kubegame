import { expect, it } from 'vitest';
import { appFiles } from '../../cli/golden/fixtures';
import { runLines } from '../../lessons/scenario';
import { enableDocker } from '../../sim/docker/setup';
import { createState } from '../../sim/state';
import { dockerModel, dockerSummary, layerLabel } from './layout';

const start = () =>
  enableDocker(createState({ seed: 'layout', files: appFiles('hello') }), { pulled: ['nginx:1.27'] });

it('shortens history lines to the instruction', () => {
  expect(layerLabel('RUN /bin/sh -c npm install --omit=dev # buildkit')).toBe('RUN npm install --omit=dev');
  expect(layerLabel('COPY server.js . # buildkit')).toBe('COPY server.js .');
  expect(layerLabel('WORKDIR /app')).toBe('WORKDIR /app');
});

it('draws a built image as base + its own layers (newest on top), with config steps listed', () => {
  const { state } = runLines(start(), ['docker build -t hello:1.0 .']);
  const model = dockerModel(state.docker!);
  const hello = model.images.find((i) => i.name === 'hello:1.0')!;
  expect(hello.blocks.map((b) => [b.label, b.kind])).toEqual([
    ['COPY server.js .', 'new'],
    ['RUN npm install --omit=dev', 'new'],
    ['COPY package.json .', 'new'],
    ['WORKDIR /app', 'new'],
    ['FROM node:24-alpine', 'base'],
  ]);
  expect(hello.config).toEqual(['ENV PORT=3000', 'EXPOSE 3000/tcp', 'CMD ["node" "server.js"]']);
  const nginx = model.images.find((i) => i.name === 'nginx:1.27')!;
  expect(nginx.blocks).toHaveLength(1);
  expect(nginx.blocks[0]!.kind).toBe('pulled');
});

it('marks layers reused from the build cache after a one-line change', () => {
  let state = runLines(start(), ['docker build -t hello:1.0 .']).state;
  state = {
    ...state,
    files: { ...state.files, 'server.js': state.files['server.js']!.replace('hello from', 'hi from') },
  };
  state = runLines(state, ['docker build -t hello:1.1 .']).state;
  const model = dockerModel(state.docker!);
  const v11 = model.images.find((i) => i.name === 'hello:1.1')!;
  expect(v11.blocks.map((b) => b.kind)).toEqual(['new', 'cached', 'cached', 'cached', 'base']);
  expect(dockerSummary(model)).toContain('hello:1.1 (5 layer blocks: 1 new, 3 cached)');
});

it('shows containers with their state and published ports, and the registry under a host', () => {
  const { state } = runLines(start(), [
    'docker build -t hello:1.0 .',
    'docker run -d --name web -p 8080:3000 hello:1.0',
    'docker run --name once busybox:1.37 sh -c "exit 3"',
    'docker run -d --name reg -p 5000:5000 registry:2',
    'docker tag hello:1.0 localhost:5000/hello:1.0',
    'docker push localhost:5000/hello:1.0',
  ]);
  const model = dockerModel(state.docker!, 'localhost:5000');
  expect(model.containers.find((c) => c.name === 'web')).toMatchObject({
    status: 'running',
    tone: 'ok',
    ports: '0.0.0.0:8080->3000/tcp, [::]:8080->3000/tcp',
  });
  expect(model.containers.find((c) => c.name === 'once')).toMatchObject({
    status: 'exited (3)',
    tone: 'err',
  });
  expect(model.registry).toEqual(['localhost:5000/hello:1.0']);
});
