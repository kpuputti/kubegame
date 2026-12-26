import { container, containersOf, finishedOk } from '../../../lessons/goals';
import type { PuzzleDef } from '../../../lessons/types';
import { REMINDERS_IMAGE, dockerMachine } from '../../world';

export const puzzle: PuzzleDef = {
  title: "Run the reminders on Rosa's laptop",
  brief:
    'This terminal is Rosa\'s laptop. Theo\'s script `remind.js` is here, but the laptop has no Node.js, so `node remind.js` fails with "command not found". ' +
    `Theo took Kit's advice and packed the script into an image on the team registry: \`${REMINDERS_IMAGE}\`. ` +
    'Run the reminders from that image, run them again in a container named `morning`, then list every container.',
  setup: () => dockerMachine(1, 'reminders'),
  enabled: { kubectl: false, docker: true },
  docker: { host: 'rosas-laptop' },
  goals: [
    {
      id: 'run',
      label: 'Run the reminders in a container from the team image',
      check: ({ state }) => containersOf(state, REMINDERS_IMAGE).some(finishedOk),
    },
    {
      id: 'morning',
      label: 'Run them again in a container named morning',
      check: ({ state }) => {
        const c = container(state, 'morning');
        return finishedOk(c) && containersOf(state, REMINDERS_IMAGE).includes(c!);
      },
    },
    {
      id: 'list',
      label: 'After both runs, list all containers, stopped ones too (docker ps -a)',
      check: (ctx) =>
        containersOf(ctx.state, REMINDERS_IMAGE).length >= 2 &&
        ctx.history.some(
          (h, i) =>
            h.exitCode === 0 &&
            /^docker\s+(container\s+(ls|list|ps)|ps)\s+(.*\s)?(-[a-z]*a[a-z]*|--all)(\s|$)/.test(h.command) &&
            // after both runs
            ctx.history
              .slice(0, i)
              .filter((p) => /^docker\s+(container\s+)?run\b/.test(p.command) && p.exitCode === 0).length >=
              2,
        ),
    },
  ],
  hints: [
    '`docker run` followed by an image name starts a container from that image. Use the full name, registry address included.',
    `Run \`docker run ${REMINDERS_IMAGE}\`. For the second one, put \`--name morning\` before the image name.`,
    `Run \`docker run ${REMINDERS_IMAGE}\`, then \`docker run --name morning ${REMINDERS_IMAGE}\`, then \`docker ps -a\`.`,
  ],
  suggestions: ['ls', 'docker images', 'docker ps -a'],
  win: [
    { who: 'rosa', text: 'fern: water today! It works on MY laptop!' },
    { who: 'theo', text: "Huh. And you never installed Node.js. Fine. That's a good trick." },
  ],
  solution: [`docker run ${REMINDERS_IMAGE}`, `docker run --name morning ${REMINDERS_IMAGE}`, 'docker ps -a'],
  settleSeconds: 5,
};
