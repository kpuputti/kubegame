import { container, envOf, publishesToNetwork, running } from '../../../lessons/goals';
import { runLines } from '../../../lessons/scenario';
import type { PuzzleDef } from '../../../lessons/types';
import { normaliseRef } from '../../../sim/docker/refs';
import type { DockerContainer } from '../../../sim/docker/types';
import { API_IMAGE, PEBBLE_API_URL, WEB_IMAGE, dockerMachine } from '../../world';

const from = (c: DockerContainer | undefined, image: string) =>
  !!c && normaliseRef(c.image) === normaliseRef(image);

export const puzzle: PuzzleDef = {
  title: 'Get Sproutwise running on Pebble',
  brief:
    'This terminal is Pebble. Theo started `api` and `web` an hour ago, but nobody can reach the API and the web container stopped. ' +
    `Run sprout-api (\`${API_IMAGE}\`) as \`api\` with its port 8080 on Pebble's port 8080, and sprout-web (\`${WEB_IMAGE}\`) as \`web\` with its port 3000 on Pebble's port 80 and \`API_URL\` set to \`${PEBBLE_API_URL}\`. ` +
    "Remove Theo's old containers, so `docker ps -a` lists only your new `api` and `web`. Both ports must be reachable from other machines in the office (publishing with `-p` as in the lesson does that). Then load the page with `curl http://localhost`.",
  setup: () => {
    const machine = dockerMachine(3, undefined, {
      apps: true,
      pulled: [API_IMAGE, WEB_IMAGE],
      hostname: 'pebble',
    });
    // Theo's attempt: no published port for the API, no API_URL for the web app.
    return runLines(machine, [
      `docker run -d --name api ${API_IMAGE}`,
      `docker run -d --name web -p 80:3000 ${WEB_IMAGE}`,
      '@wait 3600',
    ]).state;
  },
  enabled: { kubectl: false, docker: true },
  docker: { host: 'pebble' },
  goals: [
    {
      id: 'api',
      label: 'api runs sprout-api:1.1, reachable from the office network on Pebble’s port 8080',
      check: ({ state }) => {
        const c = container(state, 'api');
        return from(c, API_IMAGE) && running(c) && publishesToNetwork(c, 8080, 8080);
      },
    },
    {
      id: 'web',
      label: `web runs sprout-web:1.0, reachable from the office network on Pebble’s port 80, with API_URL=${PEBBLE_API_URL}`,
      check: ({ state }) => {
        const c = container(state, 'web');
        return (
          from(c, WEB_IMAGE) &&
          running(c) &&
          publishesToNetwork(c, 80, 3000) &&
          envOf(c, 'API_URL') === PEBBLE_API_URL
        );
      },
    },
    {
      id: 'clean',
      label: 'docker ps -a lists only api and web, both running',
      check: ({ state }) => {
        const all = state.docker?.containers ?? [];
        return (
          all.length === 2 && all.every(running) && ['api', 'web'].every((n) => all.some((c) => c.name === n))
        );
      },
    },
    {
      id: 'page',
      label: 'curl http://localhost returned the page from your new web container',
      check: ({ history }) => {
        // The curl must come after the command that started the current web container.
        const started = history.findLastIndex(
          (h) => h.exitCode === 0 && /^docker\s+(container\s+)?run\s.*--name[= ]web(\s|$)/.test(h.command),
        );
        return history.some(
          (h, i) =>
            i > started &&
            started >= 0 &&
            h.exitCode === 0 &&
            /^curl(\s+-\S+)*\s+(https?:\/\/)?(localhost|127\.0\.0\.1|pebble)(:80)?(\/\S*)?(\s+-\S+)*\s*$/.test(
              h.command,
            ),
        );
      },
    },
  ],
  hints: [
    "Start with `docker ps -a` and `docker logs web`. A container's ports and environment variables can't be changed after it's created: stop and remove it (`docker stop`, `docker rm`), then run a new one with the right options.",
    `api needs \`-p 8080:8080\`. web needs \`-p 80:3000\` and \`-e API_URL=${PEBBLE_API_URL}\`. The names stay taken until you \`docker rm\` the old containers.`,
    `Run \`docker stop api\`, \`docker rm api web\`, then \`docker run -d --name api -p 8080:8080 ${API_IMAGE}\` and ` +
      `\`docker run -d --name web -p 80:3000 -e API_URL=${PEBBLE_API_URL} ${WEB_IMAGE}\`, then \`curl http://localhost\`.`,
  ],
  suggestions: ['docker ps -a', 'docker logs web', 'docker logs api', 'curl http://localhost:8080'],
  win: [
    { who: 'rosa', text: 'It shows all three of my plants! The gardening club loves it!' },
    { who: 'pebble', text: '03:12 power supply: fail' },
    {
      who: 'theo',
      text: 'Everything is down, and I am not driving to the office at 3am. There has to be a better way.',
    },
  ],
  solution: [
    'docker stop api',
    'docker rm api web',
    `docker run -d --name api -p 8080:8080 ${API_IMAGE}`,
    `docker run -d --name web -p 80:3000 -e API_URL=${PEBBLE_API_URL} ${WEB_IMAGE}`,
    'curl http://localhost',
  ],
  settleSeconds: 5,
};
