import { container, envOf, running } from '../../../lessons/goals';
import { runLines } from '../../../lessons/scenario';
import type { QuizDef } from '../../../lessons/types';
import { API_IMAGE, PEBBLE_API_URL, WEB_IMAGE, dockerMachine } from '../../world';

const pebble = (seed: number) =>
  dockerMachine(seed, undefined, { apps: true, pulled: [API_IMAGE, WEB_IMAGE], hostname: 'pebble' });

export const quiz: QuizDef = {
  questions: [
    {
      id: 'no-publish',
      kind: 'predict',
      prompt: `You run \`docker run -d --name api ${API_IMAGE}\`. Its logs say "listening on port 8080". What does \`curl http://localhost:8080\` on the same machine do?`,
      stepRef: 'ports',
      setup: () => pebble(31),
      run: [`docker run -d --name api ${API_IMAGE}`, 'curl http://localhost:8080'],
      seconds: 1,
      expectsError: true,
      options: [
        {
          id: 'refused',
          text: "It fails: nothing answers on the machine's port 8080",
          correct: true,
          explanation:
            "Right. The app listens on the container's own network address. Without `-p`, no port on the machine's addresses leads to it.",
        },
        {
          id: 'works',
          text: 'It returns the API’s answer, because the image has `EXPOSE 8080`',
          explanation: '`EXPOSE` is only a note in the image. It publishes nothing; `-p` does.',
        },
        {
          id: 'random',
          text: 'It works on a random port that Docker picked, not on 8080',
          explanation:
            'Docker publishes nothing unless you ask (`-p`, or `-P` for random ports). Here no port is published at all.',
        },
      ],
      outcome: (state) => {
        const api = container(state, 'api');
        return api?.ports.length ? 'works' : 'refused';
      },
    },
    {
      id: 'port-order',
      kind: 'choice',
      prompt: 'You start sprout-web with `-p 8081:3000`. Where do visitors find the page?',
      stepRef: 'ports',
      options: [
        {
          id: 'host',
          text: "On the machine's port 8081 (the app inside listens on 3000)",
          correct: true,
          explanation:
            'Right. `-p <port on the machine>:<port in the container>`: the machine’s port comes first.',
        },
        {
          id: 'container',
          text: "On the machine's port 3000 (the app inside listens on 8081)",
          explanation:
            'The other way round: the first number is the port on the machine, the second the one in the container.',
        },
        {
          id: 'both',
          text: 'On both 8081 and 3000',
          explanation:
            'Only the first number is opened on the machine. Port 3000 is the container’s own port.',
        },
      ],
    },
    {
      id: 'conflict',
      kind: 'predict',
      prompt: `\`web\` stopped with \`Exited (1)\` because \`API_URL\` was missing. You run the same command again, now with \`-e API_URL=${PEBBLE_API_URL}\`. What happens?`,
      stepRef: 'replace',
      setup: () =>
        runLines(pebble(33), [`docker run -d --name web -p 80:3000 ${WEB_IMAGE}`, '@wait 3']).state,
      run: [`docker run -d --name web -p 80:3000 -e API_URL=${PEBBLE_API_URL} ${WEB_IMAGE}`],
      seconds: 3,
      expectsError: true,
      options: [
        {
          id: 'conflict',
          text: 'It fails with `Conflict`: the stopped `web` still holds the name, so run `docker rm web` first',
          correct: true,
          explanation:
            'Right. A stopped container still exists and keeps its name until you remove it with `docker rm` (or rename it).',
        },
        {
          id: 'new',
          text: 'A new `web` starts and takes the place of the stopped one',
          explanation:
            'Docker doesn’t remove the stopped `web` unless you ask (`docker rm`). It keeps its name, so the new one is refused.',
        },
        {
          id: 'restart',
          text: 'Docker starts the stopped `web` again, now with `API_URL` set',
          explanation:
            'A container’s environment variables are set when it’s created and can’t be changed. `docker run` always creates a new container.',
        },
      ],
      outcome: (state) => {
        const web = container(state, 'web');
        return running(web) && envOf(web, 'API_URL') === PEBBLE_API_URL ? 'new' : 'conflict';
      },
    },
    {
      id: 'fix-env',
      kind: 'fix',
      mode: 'command',
      prompt: `On a fresh machine, this command starts sprout-web, but the container stops at once and its logs say \`error: API_URL is not set\`. Fix the command so the app runs with \`API_URL\` set to \`${PEBBLE_API_URL}\`. Your fixed command also runs on a fresh machine, so no old \`web\` is in the way.`,
      stepRef: 'crash',
      setup: () => pebble(34),
      initial: `docker run -d --name web -p 80:3000 ${WEB_IMAGE}`,
      seconds: 3,
      check: (state) => {
        const web = container(state, 'web');
        return running(web) && envOf(web, 'API_URL') === PEBBLE_API_URL;
      },
      reference: `docker run -d --name web -p 80:3000 -e API_URL=${PEBBLE_API_URL} ${WEB_IMAGE}`,
      explanation:
        '`-e NAME=value` sets an environment variable in the container. Options go before the image name; anything after it is the command to run inside.',
    },
    {
      id: 'pebble-dies',
      kind: 'choice',
      prompt: "Pebble's power supply fails at 3am. What happens to the api and web containers?",
      stepRef: 'pebble',
      options: [
        {
          id: 'down',
          text: 'They stop with Pebble, and nothing starts them on another machine',
          correct: true,
          explanation:
            'Right. `docker run` starts containers on one machine. Keeping apps up when a machine dies needs more machines and an orchestrator.',
        },
        {
          id: 'moved',
          text: 'Docker moves them to another machine on the network',
          explanation:
            'Containers started with `docker run` belong to Pebble. Docker there has no other machines to move them to.',
        },
        {
          id: 'restart',
          text: 'A restart policy (`--restart always`) starts them again on another machine',
          explanation:
            'A restart policy starts containers again on the same machine, after a crash or when Docker starts again. If Pebble stays dead, so do they.',
        },
        {
          id: 'registry',
          text: 'They keep running on the team registry',
          explanation: 'A registry only stores images. It doesn’t run containers.',
        },
      ],
    },
  ],
};
