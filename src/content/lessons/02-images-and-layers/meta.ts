import type { LessonMeta } from '../../../lessons/types';

export const meta: LessonMeta = {
  id: '02-images-and-layers',
  order: 2,
  title: 'Images and layers',
  summary:
    'Write a Dockerfile, see the layers it makes and the cache that reuses them, and push the image to a registry.',
  minutes: 11,
  prerequisites: ['01-works-on-my-laptop'],
  objectives: [
    'Read and write a simple Dockerfile.',
    'Build an image with docker build and list its layers with docker history.',
    'Predict which build steps come from the cache after a change, and order a Dockerfile to make the most of it.',
    'Name, tag and push an image to a registry.',
  ],
  terms: [
    {
      term: 'Dockerfile',
      definition:
        'A text file of instructions (FROM, COPY, RUN, CMD, …) that docker build runs from top to bottom to make an image.',
    },
    {
      term: 'Base image',
      definition: 'The image a Dockerfile starts from with FROM. Your layers go on top of its layers.',
    },
    {
      term: 'Layer',
      definition:
        "One step's changes to the image's files. An image is a stack of layers; images built on the same base share its layers.",
    },
    {
      term: 'Build cache',
      definition:
        'Layers from earlier builds. A step whose instruction, inputs and earlier steps are unchanged is reused (CACHED); once a step has changed, that step and every later step run again.',
    },
    {
      term: 'Build context',
      definition:
        'The folder whose files a build can COPY, given as the last argument of docker build (often ".").',
    },
  ],
  commands: [
    {
      command: 'docker build -t <name>:<tag> .',
      description: 'Build an image from the Dockerfile in this folder and name it.',
    },
    {
      command: 'docker history <image>',
      description: 'List the steps that built an image, newest first, with the size each added.',
    },
    { command: 'docker tag <image> <new-name>', description: 'Give an image another name (same image ID).' },
    {
      command: 'docker push <registry>/<repo>:<tag>',
      description: 'Upload an image to the registry in its name.',
    },
  ],
  sources: [
    {
      title: 'Writing a Dockerfile',
      url: 'https://docs.docker.com/get-started/docker-concepts/building-images/writing-a-dockerfile/',
    },
    { title: 'Dockerfile reference', url: 'https://docs.docker.com/reference/dockerfile/' },
    {
      title: 'Understanding the image layers',
      url: 'https://docs.docker.com/get-started/docker-concepts/building-images/understanding-image-layers/',
    },
    {
      title: 'Using the build cache',
      url: 'https://docs.docker.com/get-started/docker-concepts/building-images/using-the-build-cache/',
    },
    { title: 'Docker build cache', url: 'https://docs.docker.com/build/cache/' },
    { title: 'Build context', url: 'https://docs.docker.com/build/concepts/context/' },
    {
      title: 'Build, tag, and publish an image',
      url: 'https://docs.docker.com/get-started/docker-concepts/building-images/build-tag-and-publish-an-image/',
    },
    { title: 'docker buildx build', url: 'https://docs.docker.com/reference/cli/docker/buildx/build/' },
    { title: 'docker image history', url: 'https://docs.docker.com/reference/cli/docker/image/history/' },
    { title: 'docker image tag', url: 'https://docs.docker.com/reference/cli/docker/image/tag/' },
    { title: 'docker image push', url: 'https://docs.docker.com/reference/cli/docker/image/push/' },
    { title: 'docker login', url: 'https://docs.docker.com/reference/cli/docker/login/' },
    {
      title: 'Image reference grammar (distribution/reference)',
      url: 'https://pkg.go.dev/github.com/distribution/reference',
    },
  ],
};
