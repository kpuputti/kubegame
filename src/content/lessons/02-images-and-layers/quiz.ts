import { runLines, withFile } from '../../../lessons/scenario';
import type { QuizDef } from '../../../lessons/types';
import { findLocalImage } from '../../../sim/docker/localImages';
import type { SimState } from '../../../sim/types';
import { REGISTRY } from '../../images';
import { SPROUT_API_PACKAGE, SPROUT_API_SERVER, THEOS_DOCKERFILE, dockerMachine } from '../../world';

const built = (seed: number, dockerfile?: string) => {
  const m = dockerMachine(seed, 'sprout-api', { pulled: ['node:24-alpine'] });
  const start = dockerfile ? withFile(m, 'Dockerfile', dockerfile) : m;
  return runLines(start, ['docker build -t sprout-api:1.0 .']).state;
};
const v11 = (state: SimState) =>
  withFile(state, 'server.js', SPROUT_API_SERVER.replace("VERSION = '1.0'", "VERSION = '1.1'"));
const package11 = (state: SimState) =>
  withFile(state, 'package.json', SPROUT_API_PACKAGE.replace('"version": "1.0.0"', '"version": "1.1.0"'));

/** The first of the image's own steps that was built (not cached) in its build: "package", "npm", "code"… */
function firstRebuilt(state: SimState, ref: string): string {
  const img = state.docker && findLocalImage(state.docker, ref);
  if (!img) return 'failed';
  const own = img.layers.slice(img.base?.layers ?? 0).filter((l) => !l.empty);
  const first = own.find((l) => l.created === img.created);
  if (!first) return 'none';
  if (/^WORKDIR/.test(first.createdBy)) return 'all';
  if (/npm install/.test(first.createdBy)) return 'npm';
  if (/^COPY package\.json/.test(first.createdBy)) return 'package';
  return 'code';
}

export const quiz: QuizDef = {
  questions: [
    {
      id: 'cmd',
      kind: 'choice',
      prompt: 'Which Dockerfile instruction sets the command a container runs when it starts?',
      stepRef: 'dockerfile',
      options: [
        {
          id: 'cmd',
          text: '`CMD`',
          correct: true,
          explanation:
            'Right. `CMD` is the default command for containers started from the image. Nothing runs it during the build.',
        },
        {
          id: 'run',
          text: '`RUN`',
          explanation:
            '`RUN` runs a command once, while the image is built, like `npm install`. Its result is saved as a layer.',
        },
        {
          id: 'expose',
          text: '`EXPOSE`',
          explanation: '`EXPOSE` only notes which port the app listens on. It runs nothing.',
        },
        {
          id: 'from',
          text: '`FROM`',
          explanation: '`FROM` picks the base image the build starts from.',
        },
      ],
    },
    {
      id: 'rebuild-package',
      kind: 'predict',
      prompt:
        'sprout-api\'s Dockerfile copies `package.json`, runs `npm install`, then copies `server.js`. You built `sprout-api:1.0`, then changed `"version": "1.0.0"` to `"1.1.0"` in `package.json`. Which steps does `docker build -t sprout-api:1.1 .` run again instead of taking them from the cache?',
      stepRef: 'cache',
      setup: () => package11(built(21)),
      run: ['docker build -t sprout-api:1.1 .'],
      seconds: 1,
      options: [
        {
          id: 'package',
          text: '`COPY package.json .`, and every step after it',
          correct: true,
          explanation:
            "Right. package.json's contents changed, so its COPY can't come from the cache, and every later step runs again too: npm install and `COPY server.js .`.",
        },
        {
          id: 'npm',
          text: 'Only `RUN npm install --omit=dev`',
          explanation:
            'The first step to change is the COPY that brings in package.json. npm install comes after it, so it runs again too, and so does `COPY server.js .`.',
        },
        {
          id: 'code',
          text: 'Only `COPY server.js .`',
          explanation:
            "server.js didn't change, but its step comes after a changed step, so it runs again anyway. The first step to run again is `COPY package.json .`.",
        },
      ],
      outcome: (state) => firstRebuilt(state, 'sprout-api:1.1'),
    },
    {
      id: 'rebuild-theo',
      kind: 'predict',
      prompt:
        "Theo's Dockerfile has `COPY . .` and then `RUN npm install --omit=dev`. He built once, changed one line in `server.js` and builds again. Which steps run again instead of coming from the cache?",
      stepRef: 'cache',
      setup: () => v11(built(22, THEOS_DOCKERFILE)),
      run: ['docker build -t sprout-api:1.1 .'],
      seconds: 1,
      options: [
        {
          id: 'code',
          text: '`COPY . .`, and then `npm install` too',
          correct: true,
          explanation:
            '`COPY . .` copies server.js, so its contents changed and the step runs again. Every step after it runs again as well, including the slow `npm install`.',
        },
        {
          id: 'npm',
          text: 'Only `RUN npm install --omit=dev`',
          explanation:
            'The first step to change is `COPY . .`, because it copies the edited server.js. npm install comes after it, so it runs again too.',
        },
        {
          id: 'none',
          text: 'None: the Dockerfile itself did not change',
          explanation:
            "For COPY, Docker also checks the contents of the copied files. server.js changed, so the COPY step can't come from the cache.",
        },
      ],
      outcome: (state) => firstRebuilt(state, 'sprout-api:1.1'),
    },
    {
      id: 'tag',
      kind: 'choice',
      prompt: 'What does `docker tag sprout-api:1.1 registry.sproutwise.example/sprout-api:1.1` do?',
      stepRef: 'registry',
      options: [
        {
          id: 'name',
          text: 'Adds a second name to the same image; both names show the same image ID',
          correct: true,
          explanation:
            'Right. Tagging copies nothing and uploads nothing. The new name tells `docker push` where the image goes.',
        },
        {
          id: 'copy',
          text: 'Makes a copy of the image under the new name, using twice the disk space',
          explanation:
            '`docker images` shows both names with the same image ID: it is one image with two names.',
        },
        {
          id: 'upload',
          text: 'Uploads the image to registry.sproutwise.example',
          explanation: 'Uploading is `docker push`. `docker tag` only changes names on your machine.',
        },
        {
          id: 'rename',
          text: 'Renames the image, so `sprout-api:1.1` no longer exists',
          explanation: 'The old name stays. An image can have any number of names.',
        },
      ],
    },
    {
      id: 'fix-push',
      kind: 'fix',
      mode: 'command',
      prompt: `Theo tagged the image as \`${REGISTRY}/sprout-api:1.1\` and ran this, but Docker answers \`push access denied\`. Fix the command so 1.1 lands on the team registry.`,
      stepRef: 'registry',
      setup: () =>
        runLines(v11(built(25)), [
          'docker build -q -t sprout-api:1.1 .',
          `docker tag sprout-api:1.1 ${REGISTRY}/sprout-api:1.1`,
        ]).state,
      initial: 'docker push sprout-api:1.1',
      seconds: 1,
      check: (state) => state.docker?.registry[`${REGISTRY}/sprout-api:1.1`] !== undefined,
      reference: `docker push ${REGISTRY}/sprout-api:1.1`,
      explanation:
        "`sprout-api:1.1` has no registry in its name, so it means `docker.io/library/sprout-api` on Docker Hub, where only Docker's official images may go. Push the name that starts with the team registry.",
    },
  ],
};
