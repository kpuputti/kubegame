import { advanceBy, runLines } from '../../../lessons/scenario';
import type { QuizDef } from '../../../lessons/types';
import { isPodReady, isTerminating } from '../../../sim/kinds/pod';
import { createState } from '../../../sim/state';
import { getObject, listObjects } from '../../../sim/store';
import type { SimState } from '../../../sim/types';

const withHello = () =>
  advanceBy(runLines(createState({ seed: 61 }), ['kubectl run hello --image=nginx:1.27']).state, 30);

const readyPod = (state: SimState, name: string) => {
  const pod = getObject(state, 'Pod', name);
  return pod !== undefined && isPodReady(pod);
};

const NO_IMAGE = `apiVersion: v1
kind: Pod
metadata:
  name: notes
spec:
  containers:
    - name: notes
      ports:
        - containerPort: 80
`;

export const quiz: QuizDef = {
  questions: [
    {
      id: 'phase-of-backoff',
      kind: 'choice',
      prompt:
        'You just created the `sprout-api` Pod, and its only container has never started. `kubectl get pods` shows STATUS `ImagePullBackOff`. Which phase is the Pod in?',
      stepRef: 'phases',
      options: [
        {
          id: 'pending',
          text: 'Pending',
          correct: true,
          explanation:
            "Right. Its only container hasn't started yet, and Pending includes the time spent getting images. ImagePullBackOff is the container's waiting reason, which STATUS shows instead of the phase.",
        },
        {
          id: 'running',
          text: 'Running',
          explanation:
            "A Running Pod's containers have been created, and at least one is running or starting. This container was never even created, because its image never arrived.",
        },
        {
          id: 'failed',
          text: 'Failed',
          explanation:
            'Failed means all containers have stopped and at least one failed. This container never started, and the kubelet keeps trying to pull its image.',
        },
        {
          id: 'backoff',
          text: 'ImagePullBackOff',
          explanation:
            "ImagePullBackOff isn't a phase. It's the reason the container is waiting. The five phases are Pending, Running, Succeeded, Failed and Unknown.",
        },
      ],
    },
    {
      id: 'delete-bare-pod',
      kind: 'predict',
      prompt:
        'You created the `hello` Pod with `kubectl run`, and it is running. Now you run `kubectl delete pod hello`. What does `kubectl get pods` show a minute later?',
      stepRef: 'pod',
      setup: withHello,
      run: ['kubectl delete pod hello'],
      seconds: 60,
      options: [
        {
          id: 'none',
          text: 'No Pods at all',
          correct: true,
          explanation:
            'Right. Nothing replaces a Pod you created by hand. You saw a controller that keeps Pods running in lesson 4; lesson 8 covers them in detail.',
        },
        {
          id: 'new',
          text: 'A new hello Pod, freshly started',
          explanation:
            "That's what a controller would do, but a Pod made with kubectl run has no controller watching over it. The kubelet restarts crashed containers inside a Pod, but it never recreates a deleted Pod.",
        },
        {
          id: 'terminating',
          text: 'hello, stuck in Terminating',
          explanation:
            "Terminating shows while the Pod's containers are being stopped. On a healthy node that takes a few seconds; by default Kubernetes waits at most 30 seconds before forcing them to stop. Then the Pod is gone.",
        },
      ],
      outcome: (state) => {
        const pods = listObjects(state, 'Pod');
        if (pods.length === 0) return 'none';
        return pods.some(isTerminating) ? 'terminating' : 'new';
      },
    },
    {
      id: 'crash-phase',
      kind: 'predict',
      prompt:
        "You run `kubectl run crashy --image=busybox:1.37 -- sh -c 'echo starting; exit 1'`. The container prints a line and exits with an error, again and again. Which phase is the Pod in five minutes later?",
      stepRef: 'phases',
      setup: () => createState({ seed: 62 }),
      run: ["kubectl run crashy --image=busybox:1.37 -- sh -c 'echo starting; exit 1'"],
      seconds: 300,
      options: [
        {
          id: 'running',
          text: 'Running',
          correct: true,
          explanation:
            'Right. The kubelet keeps restarting the container, so the Pod stays Running, even while STATUS shows Error or CrashLoopBackOff.',
        },
        {
          id: 'failed',
          text: 'Failed',
          explanation:
            'Failed is for a Pod whose containers have all stopped for good. Here the kubelet keeps restarting the container.',
        },
        {
          id: 'crashloop',
          text: 'CrashLoopBackOff',
          explanation:
            "CrashLoopBackOff isn't a phase. It's the container's waiting reason, which STATUS shows while the kubelet waits to restart it.",
        },
        {
          id: 'pending',
          text: 'Pending',
          explanation:
            'Pending is for a Pod that is still getting its containers set up, such as waiting for a node or an image. This one has started many times.',
        },
      ],
      outcome: (state) => (getObject(state, 'Pod', 'crashy')?.status.phase ?? 'gone').toLowerCase(),
    },
    {
      id: 'fix-missing-image',
      kind: 'fix',
      mode: 'yaml',
      prompt:
        'Theo wrote this manifest for a `notes` Pod that should run `nginx:1.27`. `kubectl apply` rejects it with `The Pod "notes" is invalid: spec.containers[0].image: Required value`. Add the missing line to the container so the Pod starts.',
      stepRef: 'manifest',
      setup: () => createState({ seed: 63 }),
      file: 'notes.yaml',
      initial: NO_IMAGE,
      seconds: 30,
      check: (state) => readyPod(state, 'notes'),
      reference: NO_IMAGE.replace('    - name: notes\n', '    - name: notes\n      image: nginx:1.27\n'),
      explanation:
        'Every container needs an image. Without one the API server rejects the Pod with "spec.containers[0].image: Required value".',
    },
    {
      id: 'fix-delete',
      kind: 'fix',
      mode: 'command',
      prompt:
        'This command should delete the `hello` Pod, but kubectl answers `error: the server doesn\'t have a resource type "hello"`. Fix it.',
      stepRef: 'manifest',
      setup: withHello,
      initial: 'kubectl delete hello',
      seconds: 40,
      check: (state) => getObject(state, 'Pod', 'hello') === undefined,
      reference: 'kubectl delete pod hello',
      explanation:
        'kubectl needs to know what kind of object to delete: `kubectl delete pod hello`. Without it, kubectl reads `hello` as the kind of object (like `pod`), and there is no kind called `hello`.',
    },
  ],
};
