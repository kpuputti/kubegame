import type { QuizDef } from '../../../lessons/types';
import { isTerminating } from '../../../sim/kinds/pod';
import { listObjects } from '../../../sim/store';
import { DOWN_NODE, drill } from './puzzle';

export const quiz: QuizDef = {
  questions: [
    {
      id: 'stored',
      kind: 'choice',
      prompt: 'You apply a Deployment. Where does the cluster keep it?',
      stepRef: 'components',
      options: [
        {
          id: 'etcd',
          text: 'In etcd, written there by the API server',
          correct: true,
          explanation:
            'Right. etcd holds every object in the cluster, and only the API server reads and writes it. Everything else asks the API server.',
        },
        {
          id: 'nodes',
          text: 'On the worker nodes that will run its Pods',
          explanation:
            'The nodes run the containers, but they don’t store the cluster’s objects. Each kubelet asks the API server which Pods are assigned to its node.',
        },
        {
          id: 'kubectl',
          text: 'In kubectl, on your own computer',
          explanation:
            'kubectl sends the object to the API server and keeps nothing. Close your laptop and the cluster still knows what you asked for.',
        },
      ],
    },
    {
      id: 'picks',
      kind: 'choice',
      prompt: 'A new Pod has just been created and has no node yet. What gives it one?',
      stepRef: 'components',
      options: [
        {
          id: 'scheduler',
          text: 'The scheduler, which watches for Pods without a node and picks one for each',
          correct: true,
          explanation:
            'Right. The scheduler filters out nodes that can’t run the Pod, scores the rest and writes its choice back through the API server.',
        },
        {
          id: 'kubelet',
          text: 'The kubelets, which take turns claiming new Pods',
          explanation:
            'A kubelet only runs Pods that are already assigned to its node. Choosing the node is the scheduler’s job.',
        },
        {
          id: 'controller',
          text: 'The ReplicaSet controller, as it creates the Pod',
          explanation:
            'The ReplicaSet controller creates the Pod without a node. The scheduler then picks one.',
        },
      ],
    },
    {
      id: 'heartbeat',
      kind: 'choice',
      prompt: '`node-3` loses power. What in the cluster notices, and how?',
      stepRef: 'failure',
      options: [
        {
          id: 'controller',
          text: 'The node controller, in the controller manager: node-3’s kubelet stops sending heartbeats',
          correct: true,
          explanation:
            'Right. Each kubelet regularly tells the API server that its node is alive. When those messages stop for about 50 seconds, the node controller marks the node NotReady.',
        },
        {
          id: 'kubelet',
          text: 'node-3’s kubelet, which tells the API server that it’s shutting down',
          explanation:
            'With the power gone, nothing on node-3 can send anything. The cluster has to notice the silence instead.',
        },
        {
          id: 'scheduler',
          text: 'The scheduler, the next time it tries to put a Pod on node-3',
          explanation:
            'The scheduler only places new Pods. Spotting a dead node is the node controller’s job, and it happens whether or not anything new is scheduled.',
        },
      ],
    },
    {
      id: 'back',
      kind: 'predict',
      prompt:
        '`node-3` was down long enough for its sprout-api Pod to be replaced on another node. Now it gets its power back. A minute later, where do the three sprout-api Pods run?',
      stepRef: 'failure',
      setup: () => drill(51, 400),
      run: [`@node-up ${DOWN_NODE}`],
      seconds: 60,
      options: [
        {
          id: 'stay',
          text: 'They stay on node-1 and node-2; nothing moves back to node-3',
          correct: true,
          explanation:
            'Right. The old Pod on node-3 is cleaned up, and nothing moves back. Kubernetes doesn’t rebalance running Pods by itself: node-3 just gets new Pods from now on.',
        },
        {
          id: 'rebalance',
          text: 'One of them moves back to node-3 to spread out',
          explanation:
            'The scheduler only places new Pods. It never moves a running one, so node-3 stays empty until something new is created.',
        },
        {
          id: 'four',
          text: 'Four run: node-3’s old Pod starts up again too',
          explanation:
            'The old Pod was already being deleted. When node-3’s kubelet comes back, it sees that and finishes the job instead of restarting it.',
        },
      ],
      outcome: (state) => {
        const live = listObjects(state, 'Pod').filter(
          (p) => p.metadata.labels?.['app'] === 'sprout-api' && !isTerminating(p),
        );
        if (live.length > 3) return 'four';
        return live.some((p) => p.spec.nodeName === DOWN_NODE) ? 'rebalance' : 'stay';
      },
    },
    {
      id: 'api-down',
      kind: 'choice',
      prompt:
        'A small cluster runs its whole control plane on one machine, and that machine crashes. The worker nodes are fine. What happens to the sprout-api Pods that were running?',
      stepRef: 'failure',
      options: [
        {
          id: 'keep',
          text: 'They keep running and serving, but nothing new can be created, changed or replaced until the control plane is back',
          correct: true,
          explanation:
            'Right. Each kubelet keeps running the Pods it already has, and even restarts crashed containers. But kubectl can’t reach the cluster, and if a node fails now, nothing replaces its Pods. That’s why production clusters run the control plane on several machines. (Apps that need the Kubernetes API itself are the exception, and so are apps that rely on a cluster service that ran on that machine, such as the cluster’s DNS on some small clusters.)',
        },
        {
          id: 'stop',
          text: 'They all stop within a few minutes, because the kubelets lose contact with the API server and shut their containers down',
          explanation:
            'The containers run on the nodes, and the kubelets keep them going. Losing the control plane stops changes, not the apps that are already running.',
        },
        {
          id: 'elect',
          text: 'The kubelets choose one worker node to take over as the new control plane, and the Pods carry on there',
          explanation:
            'Kubelets don’t do that. A cluster survives losing a control-plane machine only if it was set up with several (usually three).',
        },
      ],
    },
  ],
};
