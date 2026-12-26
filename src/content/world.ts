// The course's Docker world: Sproutwise's app source (workspaces), its images
// on the team registry, and what its programs do when they run. Lessons,
// transcripts and Docker views all start from here, so the story's apps behave
// the same everywhere.

import { enableDocker, type DockerOptions, type RegistryImageInput } from '../sim/docker/setup';
import type { ProgramSpec } from '../sim/docker/types';
import { createState } from '../sim/state';
import type { SimState } from '../sim/types';
import { REGISTRY } from './images';

// ---------------------------------------------------------------- sprout-api source

export const SPROUT_API_SERVER = `const express = require('express');

const VERSION = '1.0';
const port = process.env.PORT || 8080;
const app = express();

app.get('/', (req, res) => {
  res.json({ status: 'ok', plants: 3 });
});

console.log(\`sprout-api \${VERSION} starting\`);
console.log('loaded 3 watering schedules');
app.listen(port, () => console.log(\`listening on port \${port}\`));
`;

export const SPROUT_API_PACKAGE = `{
  "name": "sprout-api",
  "version": "1.0.0",
  "private": true,
  "main": "server.js",
  "dependencies": {
    "express": "^5.1.0"
  }
}
`;

/** A Dockerfile in the cache-friendly order: dependencies first, code last. */
export const SPROUT_API_DOCKERFILE = `FROM node:24-alpine
WORKDIR /app
COPY package.json .
RUN npm install --omit=dev
COPY server.js .
EXPOSE 8080
CMD ["node", "server.js"]
`;

/** Theo's first Dockerfile: copies all the code before installing packages, so any code change re-runs npm install. */
export const THEOS_DOCKERFILE = `FROM node:24-alpine
WORKDIR /app
COPY . .
RUN npm install --omit=dev
EXPOSE 8080
CMD ["node", "server.js"]
`;

const SPROUT_API_PROGRAM: ProgramSpec = {
  startupLogs: [
    'sprout-api ${VERSION} starting',
    'loaded 3 watering schedules',
    'listening on port ${PORT:-8080}',
  ],
  listen: ['${PORT:-8080}'],
  requires: ['express'],
  response: '{"status":"ok","plants":3}',
  sourceVars: { VERSION: "const VERSION = '([^']+)'" },
};

// ---------------------------------------------------------------- sprout-reminders

export const REMINDERS_SCRIPT = `const plants = [
  { name: 'fern', days: 0 },
  { name: 'basil', days: 0 },
  { name: 'cactus', days: 9 },
];

for (const plant of plants) {
  console.log(plant.days === 0 ? \`\${plant.name}: water today\` : \`\${plant.name}: fine for \${plant.days} more days\`);
}
`;

const REMINDERS_PROGRAM: ProgramSpec = {
  startupLogs: ['fern: water today', 'basil: water today', 'cactus: fine for 9 more days'],
  exitAfterSeconds: 0,
  exitCode: 0,
};

export const REMINDERS_IMAGE = `${REGISTRY}/sprout-reminders:1.0`;

// ---------------------------------------------------------------- the world

/** Files in the learner's working directory, by name. */
export const WORKSPACES: Record<string, Record<string, string>> = {
  'sprout-api': {
    Dockerfile: SPROUT_API_DOCKERFILE,
    'package.json': SPROUT_API_PACKAGE,
    'server.js': SPROUT_API_SERVER,
  },
  reminders: { 'remind.js': REMINDERS_SCRIPT },
};

function teamImages(): RegistryImageInput[] {
  return [
    {
      ref: REMINDERS_IMAGE,
      base: 'node:24-alpine',
      layers: [
        { createdBy: 'WORKDIR /app', sizeBytes: 8192 },
        { createdBy: 'COPY remind.js . # buildkit', sizeBytes: 4096 },
        { createdBy: 'CMD ["node" "remind.js"]', sizeBytes: 0 },
      ],
      config: { workdir: '/app', cmd: ['node', 'remind.js'] },
      fs: { '/app/': { content: '' }, '/app/remind.js': { content: REMINDERS_SCRIPT, source: 'remind.js' } },
    },
  ];
}

export interface WorldOptions {
  /** Images already on the machine (e.g. ["node:24-alpine"]). */
  pulled?: string[];
  /** Extra programs, keyed like DockerOptions.programs. */
  programs?: Record<string, ProgramSpec>;
  registryImages?: RegistryImageInput[];
}

/** Docker options for the course: base images plus Sproutwise's team registry. */
export function courseDocker(options: WorldOptions = {}): DockerOptions {
  return {
    registryImages: [...teamImages(), ...(options.registryImages ?? [])],
    programs: {
      'server.js': SPROUT_API_PROGRAM,
      '/app/remind.js': REMINDERS_PROGRAM,
      ...options.programs,
    },
    teamRegistries: [REGISTRY],
    ...(options.pulled ? { pulled: options.pulled } : {}),
  };
}

/** A fresh Docker machine with a workspace's files in the working directory. */
export function dockerMachine(
  seed: number | string,
  workspace?: string,
  options: WorldOptions = {},
): SimState {
  const files = workspace ? { ...WORKSPACES[workspace] } : {};
  if (workspace && !WORKSPACES[workspace]) throw new Error(`unknown workspace ${workspace}`);
  return enableDocker(createState({ seed, files, nodes: [] }), courseDocker(options));
}
