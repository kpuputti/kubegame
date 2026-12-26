import { container, envOf, running } from '../../../lessons/goals';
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
      id: 'crash-ps',
      kind: 'predict',
      prompt: `\`docker run -d --name web -p 80:3000 ${WEB_IMAGE}\` printed a container ID, but the app needs \`API_URL\` and it isn't set. What does \`docker ps\` show a few seconds later?`,
      stepRef: 'crash',
      setup: () => pebble(33),
      run: [`docker run -d --name web -p 80:3000 ${WEB_IMAGE}`],
      seconds: 3,
      options: [
        {
          id: 'gone',
          text: '`web` isn’t listed: it already stopped (`docker ps -a` shows `Exited (1)`)',
          correct: true,
          explanation:
            'Right. The ID only means Docker started the container. The app exited with an error a moment later, and `docker ps` lists only running containers.',
        },
        {
          id: 'up',
          text: '`web` is listed as `Up`, because `docker run` succeeded',
          explanation:
            '`docker run -d` succeeds as soon as the container starts. Whether the app keeps running is up to the app.',
        },
        {
          id: 'retrying',
          text: '`web` is listed as `Restarting`, while Docker waits for API_URL',
          explanation:
            'Docker doesn’t restart containers unless you set a restart policy, and it can’t supply a missing variable.',
        },
      ],
      outcome: (state) => (running(container(state, 'web')) ? 'up' : 'gone'),
    },
    {
      id: 'fix-env',
      kind: 'fix',
      mode: 'command',
      prompt: `This command starts sprout-web, but the container stops at once and its logs say \`error: API_URL is not set\`. Fix the command so the app runs with \`API_URL\` set to \`${PEBBLE_API_URL}\`.`,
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
