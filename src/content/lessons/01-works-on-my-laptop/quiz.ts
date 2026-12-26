import { containersOf, finishedOk } from '../../../lessons/goals';
import type { QuizDef } from '../../../lessons/types';
import { REMINDERS_IMAGE, dockerMachine } from '../../world';

export const quiz: QuizDef = {
  questions: [
    {
      id: 'image-contents',
      kind: 'choice',
      prompt: 'Theo packed `remind.js` into the `sprout-reminders` image. What does the image contain?',
      stepRef: 'container',
      options: [
        {
          id: 'everything',
          text: 'The script, plus the Node.js runtime, libraries and files it needs',
          correct: true,
          explanation:
            'Right. An image carries everything the program needs to run (and which command to start), so it runs the same on other machines with Docker.',
        },
        {
          id: 'script',
          text: 'Only the script; Docker adds Node.js when the container starts',
          explanation:
            "Docker doesn't install anything into a container when it starts. If the runtime isn't in the image, the container doesn't have it.",
        },
        {
          id: 'kernel',
          text: 'The script, plus a complete operating system with its own kernel',
          explanation:
            "That's a virtual machine. A container shares the kernel of the machine it runs on, so an image doesn't need one.",
        },
        {
          id: 'laptop',
          text: "The script, plus a copy of everything on Theo's laptop",
          explanation:
            'An image holds what its build puts in it: usually a base image plus the program and what it needs, not a copy of a whole machine. Copying a laptop would be huge, and would bring along whatever else happens to be installed there.',
        },
      ],
    },
    {
      id: 'three-runs',
      kind: 'predict',
      prompt:
        'On a fresh machine you run `docker run busybox:1.37 echo hi` three times. How many containers does `docker ps -a` list afterwards?',
      stepRef: 'many',
      setup: () => dockerMachine(11),
      run: Array.from({ length: 3 }, () => 'docker run busybox:1.37 echo hi'),
      seconds: 5,
      options: [
        {
          id: '3',
          text: 'Three, all stopped',
          correct: true,
          explanation:
            'Right. Every `docker run` creates a new container. Each one ran `echo`, which finished, so all three stopped, and `docker ps -a` still lists them.',
        },
        {
          id: '1',
          text: 'One: the same container ran three times',
          explanation: '`docker run` always creates a new container, even from the same image.',
        },
        {
          id: '0',
          text: 'None, because they all stopped',
          explanation:
            '`docker ps` without `-a` would show none. `docker ps -a` lists stopped containers too, until you remove them.',
        },
      ],
      outcome: (state) => String(state.docker?.containers.length ?? 0),
    },
    {
      id: 'vm',
      kind: 'choice',
      prompt: 'Why does a container start much faster than a virtual machine?',
      stepRef: 'vm',
      options: [
        {
          id: 'kernel',
          text: "It's a process that shares the host's kernel, so no operating system has to boot",
          correct: true,
          explanation:
            'Right. A virtual machine boots a whole operating system first. A container is started like any other process.',
        },
        {
          id: 'compiled',
          text: 'Docker compiles the program into faster machine code',
          explanation: "Docker runs the program as it is in the image; it doesn't change or compile it.",
        },
        {
          id: 'smaller',
          text: 'Its image is smaller than a virtual machine disk, so it loads faster',
          explanation:
            'Images are often smaller, but both are already on the machine before they start. What makes a virtual machine slow to start is booting its operating system.',
        },
        {
          id: 'memory',
          text: 'Containers are kept running in memory all the time',
          explanation:
            'A stopped container has no process at all. Starting one starts a new process, which is quick because nothing else has to boot.',
        },
      ],
    },
    {
      id: 'no-node',
      kind: 'predict',
      prompt: `Rosa's laptop has no Node.js installed. She runs \`docker run ${REMINDERS_IMAGE}\`. What happens?`,
      stepRef: 'container',
      setup: () => dockerMachine(12, 'reminders'),
      run: [`docker run ${REMINDERS_IMAGE}`],
      seconds: 5,
      options: [
        {
          id: 'works',
          text: 'The reminders print, and the container stops with exit code 0',
          correct: true,
          explanation:
            "Right. Node.js is inside the image, so it doesn't matter what is installed on the laptop.",
        },
        {
          id: 'no-node',
          text: 'The container fails because Node.js is not installed',
          explanation:
            "The container uses the Node.js from the image, not from the laptop. That's the point of packing it in.",
        },
        {
          id: 'install',
          text: 'Docker asks Rosa to install Node.js first',
          explanation:
            "Docker doesn't look at what the laptop has installed. It only needs the image, which it pulls from the registry.",
        },
      ],
      outcome: (state) => (containersOf(state, REMINDERS_IMAGE).some(finishedOk) ? 'works' : 'no-node'),
    },
    {
      id: 'fix-name',
      kind: 'fix',
      mode: 'command',
      prompt:
        "Rosa typed this to run Theo's reminders, but Docker answers `pull access denied for sprout-reminders, repository does not exist`. The image is `sprout-reminders`, tag `1.0`, on the team registry `registry.sproutwise.example`. Fix the command.",
      stepRef: 'many',
      setup: () => dockerMachine(13),
      initial: 'docker run sprout-reminders',
      seconds: 5,
      check: (state) => containersOf(state, REMINDERS_IMAGE).some(finishedOk),
      reference: `docker run ${REMINDERS_IMAGE}`,
      explanation:
        'Without a registry in the name, Docker looks on Docker Hub, which has no such image. Without a tag it asks for `latest`. The error also mentions `docker login`, but logging in is not the problem: Docker looked in the wrong place. The full name is `registry.sproutwise.example/sprout-reminders:1.0`.',
    },
  ],
};
