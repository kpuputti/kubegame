import { runLines } from '../../../lessons/scenario';
import type { PuzzleDef } from '../../../lessons/types';
import { isDir } from '../../../sim/docker/fs';
import { findLocalImage } from '../../../sim/docker/localImages';
import type { DockerImage } from '../../../sim/docker/types';
import type { SimState } from '../../../sim/types';
import { REGISTRY } from '../../images';
import { SPROUT_API_DOCKERFILE, SPROUT_API_SERVER, THEOS_DOCKERFILE, dockerMachine } from '../../world';

const PUSHED = `${REGISTRY}/sprout-api:1.1`;
const V11 = SPROUT_API_SERVER.replace("VERSION = '1.0'", "VERSION = '1.1'");

const image = (state: SimState, ref: string) =>
  state.docker ? findLocalImage(state.docker, ref) : undefined;

/** The image's own layers (above the base image). */
const ownLayers = (img: DockerImage) => img.layers.slice(img.base?.layers ?? 0).filter((l) => !l.empty);
const npmLayer = (img: DockerImage) => ownLayers(img).find((l) => /\bnpm (install|i|ci)\b/.test(l.createdBy));
/** The first layer that copied server.js in (by name, glob or the whole folder). */
const codeLayer = (img: DockerImage) => ownLayers(img).findIndex((l) => l.copied?.includes('server.js'));

/** npm install ran with package.json in place (so express got installed), before server.js was copied. */
export function installsBeforeCode(img: DockerImage | undefined): boolean {
  const npm = img && npmLayer(img);
  // npm installs into the working directory, wherever WORKDIR put it.
  const workdir = (img?.config.workdir || '/').replace(/\/$/, '');
  if (!img || !npm || !isDir(img.fs, `${workdir}/node_modules/express`)) return false;
  const code = codeLayer(img);
  return code >= 0 && ownLayers(img).indexOf(npm) < code;
}

/** server.js (copied from the workspace, wherever it went in the image) has VERSION 1.1. */
const hasVersion = (img: { fs: DockerImage['fs'] } | undefined) =>
  Object.values(img?.fs ?? {}).some((f) => f.source === 'server.js' && f.content.includes("VERSION = '1.1'"));

const layerIds = (img: { layers: { id: string }[] }) => img.layers.map((l) => l.id).join(',');

export const puzzle: PuzzleDef = {
  title: 'Stop reinstalling everything',
  brief:
    "This terminal is Theo's laptop. His Dockerfile copies all the code (`COPY . .`) before `npm install`, so every code change reinstalls the packages. " +
    'Change it to copy only `package.json` before `npm install`, and copy `server.js` after it. Build `sprout-api:1.0`. Then set `VERSION` to `1.1` in `server.js`, ' +
    `build \`sprout-api:1.1\` and check that \`npm install\` says CACHED. Finally push 1.1 to the team registry as \`${PUSHED}\`.`,
  setup: () => {
    const machine = dockerMachine(2, 'sprout-api', { pulled: ['node:24-alpine'] });
    const withTheos = { ...machine, files: { ...machine.files, Dockerfile: THEOS_DOCKERFILE } };
    // Theo built 1.0 with his Dockerfile a few minutes ago.
    return runLines(withTheos, ['docker build -t sprout-api:1.0 .', '@wait 300']).state;
  },
  enabled: { kubectl: false, docker: true },
  editor: [
    { path: 'Dockerfile', content: THEOS_DOCKERFILE },
    { path: 'server.js', content: SPROUT_API_SERVER },
  ],
  docker: { host: 'theos-laptop', registry: REGISTRY },
  goals: [
    {
      id: 'order',
      label: 'sprout-api:1.1 installs the packages from package.json before it copies server.js',
      check: ({ state }) => installsBeforeCode(image(state, 'sprout-api:1.1')),
    },
    {
      id: 'version',
      label: "sprout-api:1.1 has VERSION = '1.1' in server.js",
      check: ({ state }) => hasVersion(image(state, 'sprout-api:1.1')),
    },
    {
      id: 'cached',
      label: 'Building sprout-api:1.1 reused the cached npm install layer',
      check: ({ state }) => {
        const img = image(state, 'sprout-api:1.1');
        const npm = img && npmLayer(img);
        return !!img && !!npm && npm.created < img.created;
      },
    },
    {
      id: 'pushed',
      label: `This sprout-api:1.1 is on the team registry as ${PUSHED}`,
      check: ({ state }) => {
        const pushed = state.docker?.registry[PUSHED];
        const local = image(state, 'sprout-api:1.1');
        return !!pushed && !!local && hasVersion(pushed) && layerIds(pushed) === layerIds(local);
      },
    },
  ],
  hints: [
    'Docker reuses a layer only if its step and every step before it are unchanged. `COPY . .` copies server.js too, so changing the code changes that step, and `npm install` after it runs again.',
    'Copy only `package.json` first, then `RUN npm install --omit=dev`, then copy `server.js`. Build `sprout-api:1.0`, change `VERSION` in server.js, and build `sprout-api:1.1`: the npm step should say CACHED. Then `docker tag` and `docker push`.',
    'In the Dockerfile, replace `COPY . .` with `COPY package.json .` and add `COPY server.js .` after the `RUN` line. Run `docker build -t sprout-api:1.0 .`. ' +
      "In server.js change `VERSION = '1.0'` to `VERSION = '1.1'`, then run `docker build -t sprout-api:1.1 .`, " +
      `\`docker tag sprout-api:1.1 ${PUSHED}\` and \`docker push ${PUSHED}\`.`,
  ],
  suggestions: [
    'cat Dockerfile',
    'docker images',
    'docker history sprout-api:1.0',
    'docker build -t sprout-api:1.0 .',
  ],
  win: [
    { who: 'theo', text: 'npm install: CACHED. I could get used to this.' },
    { who: 'rosa', text: 'And 1.1 is on the team registry, so anyone can run it. Even me!' },
  ],
  solution: [
    '@write Dockerfile',
    'docker build -t sprout-api:1.0 .',
    '@write server.js',
    'docker build -t sprout-api:1.1 .',
    `docker tag sprout-api:1.1 ${PUSHED}`,
    `docker push ${PUSHED}`,
  ],
  solutionFiles: { Dockerfile: SPROUT_API_DOCKERFILE, 'server.js': V11 },
  settleSeconds: 5,
};
