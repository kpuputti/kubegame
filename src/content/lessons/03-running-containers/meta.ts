import type { LessonMeta } from '../../../lessons/types';

export const meta: LessonMeta = {
  id: '03-running-containers',
  order: 3,
  title: 'Running containers',
  summary:
    'Run servers in the background, publish their ports, read their logs and fix a container that stops, then see why one machine is not enough.',
  minutes: 20,
  prerequisites: ['02-images-and-layers'],
  objectives: [
    'Run a server container in the background with docker run -d and a name.',
    'Publish a container port on the machine with -p and check it with curl.',
    'Find out why a container stopped with docker ps -a and docker logs, and fix it with -e.',
    'Stop and remove containers.',
    'Explain why a single machine is a single point of failure.',
  ],
  terms: [
    {
      term: 'Detached',
      definition:
        'A container started with docker run -d runs in the background; Docker prints its ID and gives you the prompt back.',
    },
    {
      term: 'Publish a port',
      definition:
        "Make a container's port reachable on the machine: -p 8080:3000 sends the machine's port 8080 to port 3000 in the container.",
    },
    {
      term: 'Container logs',
      definition:
        'What the app in a container wrote to its output. docker logs shows them, even after the container stopped.',
    },
    {
      term: 'Exit code',
      definition:
        'The number a process returns when it ends: 0 means success. Anything else means it failed or was forced to stop.',
    },
    {
      term: 'Single point of failure',
      definition: 'One part whose failure takes the whole system down, such as the only server.',
    },
  ],
  commands: [
    {
      command: 'docker run -d --name <name> <image>',
      description: 'Start a container in the background with a name.',
    },
    {
      command: 'docker run -p <machine port>:<container port> …',
      description: 'Publish a container port on the machine.',
    },
    { command: 'docker run -e NAME=value …', description: 'Set an environment variable in the container.' },
    { command: 'docker logs <name>', description: 'Show what the app in a container printed.' },
    { command: 'docker stop <name>', description: 'Stop a running container (forced after 10 seconds).' },
    { command: 'docker rm <name>', description: 'Remove a stopped container, freeing its name.' },
    { command: 'curl http://localhost:<port>', description: 'Request a page from this machine.' },
  ],
  sources: [
    { title: 'Running containers', url: 'https://docs.docker.com/engine/containers/run/' },
    { title: 'docker container run', url: 'https://docs.docker.com/reference/cli/docker/container/run/' },
    { title: 'Port publishing and mapping', url: 'https://docs.docker.com/engine/network/port-publishing/' },
    { title: 'Dockerfile reference: EXPOSE', url: 'https://docs.docker.com/reference/dockerfile/#expose' },
    { title: 'docker container ls', url: 'https://docs.docker.com/reference/cli/docker/container/ls/' },
    { title: 'docker container logs', url: 'https://docs.docker.com/reference/cli/docker/container/logs/' },
    { title: 'docker container stop', url: 'https://docs.docker.com/reference/cli/docker/container/stop/' },
    { title: 'docker container rm', url: 'https://docs.docker.com/reference/cli/docker/container/rm/' },
    {
      title: 'Start containers automatically',
      url: 'https://docs.docker.com/engine/containers/start-containers-automatically/',
    },
    { title: 'Overview of Kubernetes', url: 'https://kubernetes.io/docs/concepts/overview/' },
  ],
};
