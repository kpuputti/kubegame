// Turns the API calls of one command into a step-by-step story of what the
// control plane does with it: kubectl → API server → etcd → watchers
// (controllers, scheduler) → kubelet. Pure, so the captions can be tested.

import type { ApiCall } from '../../cli/types';

export type Component = 'kubectl' | 'apiserver' | 'etcd' | 'controllers' | 'scheduler' | 'node';

export interface FlowStep {
  from: Component;
  /** Same as `from` for work a component does by itself. */
  to: Component;
  caption: string;
}

export interface FlowStory {
  title: string;
  steps: FlowStep[];
  /** Further API requests the same command made, not animated. */
  extraCalls: number;
}

const HTTP_METHOD: Record<ApiCall['verb'], string> = {
  get: 'GET',
  list: 'GET',
  create: 'POST',
  update: 'PUT',
  patch: 'PATCH',
  delete: 'DELETE',
};

const isWrite = (c: ApiCall): boolean => c.verb !== 'get' && c.verb !== 'list';

function target(c: ApiCall): string {
  return c.name ? `${c.kind} "${c.name}"` : `${c.kind} objects`;
}

const step = (from: Component, to: Component, caption: string): FlowStep => ({ from, to, caption });

function readSteps(c: ApiCall): FlowStep[] {
  return [
    step(
      'kubectl',
      'apiserver',
      `kubectl sends an HTTPS ${HTTP_METHOD[c.verb]} request for ${target(c)} to the API server.`,
    ),
    step(
      'apiserver',
      'apiserver',
      'The API server checks who is asking (authentication) and whether they may read this (authorization).',
    ),
    step(
      'apiserver',
      'etcd',
      'It reads the data, from etcd or from its own cache of etcd. Only the API server talks to etcd directly.',
    ),
    step(
      'apiserver',
      'kubectl',
      'kubectl receives the objects and formats them for your terminal. Nothing in the cluster changed.',
    ),
  ];
}

function acceptSteps(c: ApiCall): FlowStep[] {
  return [
    step(
      'kubectl',
      'apiserver',
      `kubectl sends an HTTPS ${HTTP_METHOD[c.verb]} request for ${target(c)} to the API server.`,
    ),
    step(
      'apiserver',
      'apiserver',
      'The API server authenticates and authorizes the request, runs admission control and validates the object.',
    ),
    step(
      'apiserver',
      'etcd',
      c.verb === 'delete'
        ? 'It records the deletion in etcd, the cluster’s key-value store. Only the API server talks to etcd directly.'
        : 'It stores the new desired state in etcd, the cluster’s key-value store. Only the API server talks to etcd directly.',
    ),
  ];
}

const replyStep = (c: ApiCall): FlowStep =>
  c.verb === 'delete'
    ? step(
        'apiserver',
        'kubectl',
        'kubectl prints that it was deleted, then (by default) waits until the object is really gone.',
      )
    : step(
        'apiserver',
        'kubectl',
        'The API server answers kubectl, which prints the result. Your command is finished, but nothing has changed on the nodes yet: the rest happens in the background.',
      );

const schedulerToKubelet: FlowStep[] = [
  step(
    'apiserver',
    'scheduler',
    'The scheduler watches for Pods that have no node yet. It filters and scores the nodes and picks one for each Pod.',
  ),
  step('scheduler', 'apiserver', 'It writes that choice (a binding) back through the API server.'),
  step(
    'apiserver',
    'node',
    'The kubelet on the chosen node sees a Pod bound to it and starts its containers through the container runtime.',
  ),
  step(
    'node',
    'apiserver',
    'The kubelet keeps reporting the Pod’s status (Running, Ready, restarts) back to the API server.',
  ),
];

const replicaSetOnward: FlowStep[] = [
  step(
    'apiserver',
    'controllers',
    'The ReplicaSet controller compares the number of matching Pods with its replicas count.',
  ),
  step(
    'controllers',
    'apiserver',
    'It creates the missing Pods (or deletes extra ones) through the API server.',
  ),
  ...schedulerToKubelet,
];

/** What happens after the API server has accepted a write. */
function watcherSteps(c: ApiCall): FlowStep[] {
  if (c.verb === 'delete') {
    switch (c.kind) {
      case 'Pod':
        return [
          step(
            'apiserver',
            'controllers',
            'If a ReplicaSet owns the Pod, the ReplicaSet controller sees it marked for deletion, stops counting it, and creates a replacement at once.',
          ),
          step(
            'apiserver',
            'node',
            'The kubelet on the Pod’s node sees it is terminating. It asks the containers to stop, and forces them after the grace period (30 seconds by default).',
          ),
          step(
            'node',
            'apiserver',
            'When the containers have stopped, the kubelet tells the API server, which removes the Pod object.',
          ),
        ];
      case 'Deployment':
      case 'ReplicaSet':
        return [
          step(
            'apiserver',
            'controllers',
            `The garbage collector (in kube-controller-manager) sees objects whose owner, the ${c.kind}, is gone.`,
          ),
          step(
            'controllers',
            'apiserver',
            `It deletes the objects the ${c.kind} owned through the API server (kubectl returns without waiting for this).`,
          ),
          step('apiserver', 'node', 'Kubelets see their Pods terminating and stop the containers.'),
        ];
      case 'Service':
        return [
          step(
            'apiserver',
            'controllers',
            'The garbage collector removes the Service’s EndpointSlices (its lists of Pod addresses).',
          ),
          step('apiserver', 'node', 'kube-proxy on every node removes the forwarding rules for the Service.'),
        ];
      default:
        return [];
    }
  }
  switch (c.kind) {
    case 'Deployment':
      return [
        step(
          'apiserver',
          'controllers',
          'The Deployment controller (in kube-controller-manager) watches Deployments and sees the change.',
        ),
        step(
          'controllers',
          'apiserver',
          'It creates or scales ReplicaSets through the API server so they match the Deployment’s template and replica count.',
        ),
        ...replicaSetOnward,
      ];
    case 'ReplicaSet':
      return replicaSetOnward;
    case 'Pod':
      return schedulerToKubelet;
    case 'Service':
      return [
        step(
          'apiserver',
          'controllers',
          'The EndpointSlice controller finds the Pods that match the Service’s selector and records which of them are ready.',
        ),
        step('controllers', 'apiserver', 'It writes EndpointSlices listing those Pods’ IP addresses.'),
        step(
          'apiserver',
          'node',
          'kube-proxy on every node watches Services and EndpointSlices and updates the node’s forwarding rules.',
        ),
      ];
    case 'Node':
      return [
        step(
          'apiserver',
          'scheduler',
          'The scheduler watches Nodes too. It uses the node’s new labels, taints or unschedulable flag when placing Pods from now on.',
        ),
      ];
    default:
      return [
        step(
          'apiserver',
          'apiserver',
          `The ${c.kind} is stored. Any component that watches ${c.kind}s reacts to it from here.`,
        ),
      ];
  }
}

/** Build the animated story for one command's API calls (the first write wins; otherwise the first read). */
export function buildFlowStory(calls: readonly ApiCall[]): FlowStory | undefined {
  const main = calls.find(isWrite) ?? calls[0];
  if (!main) return undefined;
  const title = `${HTTP_METHOD[main.verb]} ${target(main)}`;
  const extraCalls = calls.length - 1;
  if (!isWrite(main)) return { title, steps: readSteps(main), extraCalls };
  return { title, steps: [...acceptSteps(main), replyStep(main), ...watcherSteps(main)], extraCalls };
}
