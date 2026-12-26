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

  it.each([
    ["Theo's order", 'COPY . .\nRUN npm install --omit=dev\n'],
    ['npm install moved above COPY . . (no package.json yet)', 'RUN npm install --omit=dev\nCOPY . .\n'],
    ['no npm install', 'COPY . .\n'],
  ])('rejects %s', (_, middle) => {
    expect(installsBeforeCode(build(`FROM node:24-alpine\nWORKDIR /app\n${middle}${TAIL}`))).toBe(false);
  });
});
