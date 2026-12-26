import type { LessonMeta } from '../../../lessons/types';

export const meta: LessonMeta = {
  id: '01-works-on-my-laptop',
  order: 1,
  title: 'It works on my laptop',
  summary: 'Why programs break on other machines, and how images and containers carry everything along.',
  minutes: 15,
  prerequisites: [],
  objectives: [
    'Explain what a running program depends on besides its code.',
    'Tell an image from a container.',
    'Run a container from an image with docker run, and list images and containers.',
    'Explain how a container differs from a virtual machine.',
  ],
  terms: [
    {
      term: 'Process',
      definition:
        'A running program, with its own memory, open files, network connections and settings such as environment variables.',
    },
    {
      term: 'Image',
      definition:
        "A read-only package with everything a program needs to run: code, runtime, libraries, other files, and settings such as the command to start. It doesn't include a kernel.",
    },
    {
      term: 'Container',
      definition:
        "A process started from an image. It sees the image's files and has its own view of processes and network; it shares the host's kernel.",
    },
    {
      term: 'Docker',
      definition:
        'A program that downloads images and runs containers from them. It must be installed on the machine.',
    },
    {
      term: 'Registry',
      definition:
        'A server that stores images. Docker pulls images from it; without a registry in the name, Docker uses Docker Hub.',
    },
    {
      term: 'Tag',
      definition:
        'The part after the colon at the end of an image name, usually a version: in busybox:1.37 the tag is 1.37. Without one, Docker uses latest.',
    },
  ],
  commands: [
    {
      command: 'docker run <image> [command]',
      description: 'Start a container from an image (pulling the image first if needed).',
    },
    {
      command: 'docker run --name <name> <image>',
      description: 'Start a container with a name of your choice.',
    },
    { command: 'docker images', description: 'List the images on this machine.' },
    { command: 'docker ps', description: 'List running containers.' },
    { command: 'docker ps -a', description: 'List all containers, stopped ones too.' },
  ],
  sources: [
    {
      title: 'Virtual Machine Manager (Docker Desktop)',
      url: 'https://docs.docker.com/desktop/features/vmm/',
    },
    { title: 'Running containers', url: 'https://docs.docker.com/engine/containers/run/' },
    {
      title: 'What is a container?',
      url: 'https://docs.docker.com/get-started/docker-concepts/the-basics/what-is-a-container/',
    },
    {
      title: 'What is an image?',
      url: 'https://docs.docker.com/get-started/docker-concepts/the-basics/what-is-an-image/',
    },
    {
      title: 'What is a registry?',
      url: 'https://docs.docker.com/get-started/docker-concepts/the-basics/what-is-a-registry/',
    },
    { title: 'Docker overview', url: 'https://docs.docker.com/get-started/docker-overview/' },
    { title: 'docker container run', url: 'https://docs.docker.com/reference/cli/docker/container/run/' },
    { title: 'docker container ls', url: 'https://docs.docker.com/reference/cli/docker/container/ls/' },
    { title: 'docker image ls', url: 'https://docs.docker.com/reference/cli/docker/image/ls/' },
    { title: 'Docker Desktop WSL 2 backend', url: 'https://docs.docker.com/desktop/features/wsl/' },
    {
      title: 'Docker Desktop for Mac FAQ',
      url: 'https://docs.docker.com/desktop/troubleshoot-and-support/faqs/macfaqs/',
    },
  ],
};
