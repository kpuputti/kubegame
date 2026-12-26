// The "order" goal judges what the layers did (which files each COPY brought
// in, whether express got installed), so any valid Dockerfile passes and a
// broken one doesn't (review round 1).

import { runLines, withFile } from '../../../lessons/scenario';
import { findLocalImage } from '../../../sim/docker/localImages';
import { installsBeforeCode, puzzle } from './puzzle';

function build(dockerfile: string) {
  const state = runLines(withFile(puzzle.setup(), 'Dockerfile', dockerfile), [
    'docker build -t sprout-api:1.1 .',
  ]);
  expect(state.failures).toEqual([]);
  return findLocalImage(state.state.docker!, 'sprout-api:1.1');
}

const TAIL = 'EXPOSE 8080\nCMD ["node", "server.js"]\n';

describe('lesson 2 puzzle: installsBeforeCode', () => {
  it.each([
    ['the lesson order', 'COPY package.json .\nRUN npm install --omit=dev\nCOPY server.js .\n'],
    ['package*.json and COPY . . after', 'COPY package*.json ./\nRUN npm install --omit=dev\nCOPY . .\n'],
    ['./server.js and npm i', 'COPY ./package.json ./\nRUN npm i --omit=dev\nCOPY ./server.js .\n'],
  ])('accepts %s', (_, middle) => {
    expect(installsBeforeCode(build(`FROM node:24-alpine\nWORKDIR /app\n${middle}${TAIL}`))).toBe(true);
  });

  it('accepts another WORKDIR', () => {
    const middle = 'COPY package.json .\nRUN npm install --omit=dev\nCOPY server.js .\n';
    expect(installsBeforeCode(build(`FROM node:24-alpine\nWORKDIR /usr/src/app\n${middle}${TAIL}`))).toBe(
      true,
    );
  });

  it.each([
    ["Theo's order", 'COPY . .\nRUN npm install --omit=dev\n'],
    ['npm install moved above COPY . . (no package.json yet)', 'RUN npm install --omit=dev\nCOPY . .\n'],
    ['no npm install', 'COPY . .\n'],
  ])('rejects %s', (_, middle) => {
    expect(installsBeforeCode(build(`FROM node:24-alpine\nWORKDIR /app\n${middle}${TAIL}`))).toBe(false);
  });
});

describe('lesson 2 puzzle: the pushed goal', () => {
  const pushedGoal = puzzle.goals.find((g) => g.id === 'pushed')!;
  const files = puzzle.solutionFiles!;

  it('fails when the registry holds an older 1.1 than the local one', () => {
    // Push a 1.1 built with Theo's order, then fix the Dockerfile and rebuild without pushing again.
    const r = runLines(
      puzzle.setup(),
      [
        '@write server.js',
        'docker build -t sprout-api:1.1 .',
        'docker tag sprout-api:1.1 registry.sproutwise.example/sprout-api:1.1',
        'docker push registry.sproutwise.example/sprout-api:1.1',
        '@write Dockerfile',
        'docker build -t sprout-api:1.1 .',
      ],
      { files },
    );
    expect(r.failures).toEqual([]);
    expect(pushedGoal.check({ state: r.state, history: r.history })).toBe(false);
  });
});
