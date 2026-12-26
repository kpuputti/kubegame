// Goals that judge more than the final state (review round 2): the page must
// be fetched from the final web container, and only ports reachable from
// other machines count.

import { runLines } from '../../../lessons/scenario';
import { API_IMAGE, PEBBLE_API_URL, WEB_IMAGE } from '../../world';
import { puzzle } from './puzzle';

const goal = (id: string) => puzzle.goals.find((g) => g.id === id)!;
const CLEAN = ['docker stop api', 'docker rm api web', `docker run -d --name api -p 8080:8080 ${API_IMAGE}`];

describe('lesson 3 puzzle goals', () => {
  it('accepts curl http://pebble, the machine’s own name', () => {
    const run = runLines(puzzle.setup(), [
      ...CLEAN,
      `docker run -d --name web -p 80:3000 -e API_URL=${PEBBLE_API_URL} ${WEB_IMAGE}`,
      'curl http://pebble',
    ]);
    expect(run.failures).toEqual([]);
    expect(puzzle.goals.every((g) => g.check(run))).toBe(true);
  });

  it('does not count a curl made before the final web container started', () => {
    const run = runLines(puzzle.setup(), [
      ...CLEAN,
      `docker run -d --name web -p 80:3000 -e API_URL=http://localhost:8080 ${WEB_IMAGE}`,
      'curl http://localhost',
      'docker stop web',
      'docker rm web',
      `docker run -d --name web -p 80:3000 -e API_URL=${PEBBLE_API_URL} ${WEB_IMAGE}`,
    ]);
    expect(run.failures).toEqual([]);
    expect(goal('web').check(run)).toBe(true);
    expect(goal('page').check(run)).toBe(false);
  });

  it('rejects ports published on 127.0.0.1 only', () => {
    const run = runLines(puzzle.setup(), [
      'docker stop api',
      'docker rm api',
      `docker run -d --name api -p 127.0.0.1:8080:8080 ${API_IMAGE}`,
    ]);
    expect(run.failures).toEqual([]);
    expect(goal('api').check(run)).toBe(false);
  });
});
