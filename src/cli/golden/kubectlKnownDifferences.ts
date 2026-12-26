// Fixture blocks whose simulator output may differ from the real capture.
// Keyed by scenario, then by command (without "kubectl ") or by block index
// ("#3") when a scenario runs the same command more than once. Every entry
// says why; user-visible ones are also rows in docs/SIMPLIFICATIONS.md.
//
// `ignore` drops matching lines from both outputs before comparing (the
// rest must still match); without it the block is skipped entirely.

export interface KnownDifference {
  reason: string;
  ignore?: readonly RegExp[];
  /** Compare the real output only from the first line matching this (earlier lines are a capture artefact). */
  expectedFrom?: RegExp;
}

/**
 * The fixture pods exit before kubectl attaches, so kubectl prints the logs,
 * warns that it couldn't attach, and streams the logs again. The simulator
 * prints what kubectl shows when it attaches in time (output once).
 */
const ATTACH_RACE: KnownDifference = {
  reason:
    'Real capture hit the attach race (container exited before kubectl attached): logs printed twice around an ' +
    '"unable to upgrade connection" warning. The simulator prints the attached-in-time output.',
  expectedFrom: /^All commands and output from this session/,
  ignore: [/^warning: couldn't attach to pod\//],
};

/** Which node pulls an image first depends on random scheduling ties. */
const PULL_LINES = [/Pulling image "/, /Successfully pulled image "/, /already present on machine/];

const SYSTEM_PODS_ON_NODE: KnownDifference = {
  reason:
    "kind's ProviderID and the kube-system pods (kindnet, kube-proxy) and their requests are not simulated: " +
    'the control plane and node agents run outside the simulated cluster.',
  ignore: [
    /^ProviderID:/,
    /kube-system/,
    /^Non-terminated Pods:/,
    /^\s+(cpu|memory)\s+\S+ \(\d+%\)\s+\S+ \(\d+%\)$/,
  ],
};

const PULL_PLACEMENT: KnownDifference = {
  reason: 'Which node pulls an image first (Pulling/Pulled events) depends on random scheduling ties.',
  ignore: PULL_LINES,
};

export const KNOWN_DIFFERENCES: Record<string, Record<string, KnownDifference>> = {
  dns: { all: ATTACH_RACE },
  // Captured by hand on a one-node kind cluster where nginx:1.28 was not yet pulled.
  'pod-bad-repo': {
    'describe pod t2': {
      reason: 'One-node capture cluster (Node, Scheduled) and back-off timing (order of the BackOff lines).',
      ignore: [/^Node:/, /Scheduled/, /Back-off pulling/, /Error: ImagePullBackOff/],
    },
  },
  'pod-image-change': {
    '#1': {
      reason:
        'Pull back-off timing: at 78s the real pod was in ImagePullBackOff, the simulated one is between ' +
        'retries in ErrImagePull (both alternate; see SIMPLIFICATIONS "Image pull back-off").',
    },
    'describe pod fixme': {
      reason: 'One-node capture cluster (Node, Scheduled) and back-off timing (order of the BackOff lines).',
      ignore: [/^Node:/, /Scheduled/, /Back-off pulling/, /Error: ImagePullBackOff/],
    },
    'describe pod running': {
      reason:
        'One-node capture cluster and image presence: the real node had to pull both images, so its ' +
        'Pulling/Pulled lines and event order differ. Killing, states and restart count must match.',
      ignore: [/^Node:/, /Scheduled/, ...PULL_LINES, /Container (created|started)$/],
    },
  },
  'crashloop-timeline': {
    'get pod crashloop': {
      reason:
        'Exact restart times and Error/CrashLoopBackOff windows depend on kubelet sync timing; ' +
        'the "crashloop timeline (tolerance)" test compares them within limits instead.',
    },
    'describe pod crashloop': {
      reason:
        'Whether the container is between restarts (Terminated) or backing off (Waiting) at this second is timing.',
      ignore: [/^\s+(State|Reason|Exit Code|Started|Finished):/],
    },
    "get pod crashloop -o 'jsonpath={.status.containerStatuses[0].state}'": {
      reason: '-o jsonpath is out of scope (docs/DESIGN.md lists the supported output formats).',
    },
  },
  relabel: {
    '#4': {
      reason:
        '-o jsonpath is out of scope (docs/DESIGN.md lists the supported output formats). The release itself is checked by the next block: the relabelled Pod no longer matches app=web and a replacement exists.',
    },
  },
  'kube-system': {
    all: {
      reason:
        'The simulator runs the control plane outside the cluster; kubectl explains that instead of listing ' +
        'system pods (SIMPLIFICATIONS: Cluster and API).',
    },
  },
  'apply-pod': {
    'apply -f errors/pod-update.yaml': {
      reason:
        'The API server appends a Go diff of the whole pod spec; the simulator prints only the error line.',
      ignore: [/^(?!The Pod "hello" is invalid)/],
    },
  },
  'describe-node': { 'describe node kubegame-worker': SYSTEM_PODS_ON_NODE },
  'node-failure': { 'describe node kubegame-worker2': SYSTEM_PODS_ON_NODE },
  'describe-pod-completed': { 'describe pod complete-pod': PULL_PLACEMENT },
  'describe-pod-crash': { 'describe pod crash-pod': PULL_PLACEMENT },
  'describe-pod-failed': { 'describe pod failed-pod': PULL_PLACEMENT },
  'describe-pod-terminating': { 'describe pod slow-stop-pod': PULL_PLACEMENT },
  'get-events': {
    'get events': {
      reason:
        'Pull events depend on scheduling ties; IPAddressWrongReference is an API server repair event after a ' +
        'Service is deleted and re-created, which the simulator does not model.',
      ignore: [...PULL_LINES, /IPAddressWrongReference/],
    },
    'get events --field-selector type=Warning': {
      reason: 'IPAddressWrongReference (API server IP repair) is not modelled.',
      ignore: [/IPAddressWrongReference/],
    },
  },
  lifecycle: {
    '#1': {
      reason:
        'Status 4s after creation: the real kubelet notices a container exit up to ~1s later (PLEG relist), so ' +
        'quick-exiting containers still show Running; the simulator reports the exit in the next tick.',
      ignore: [/^(complete-pod|crash-pod)\s/],
    },
  },
  rollout: {
    '#4': {
      reason:
        'Real nginx pods take about a second to stop, so the old pods still show as Completed/Terminating; the ' +
        'simulator removes them within the tick.',
      ignore: [/\s(Completed|Terminating)\s/],
    },
  },
  explain: {
    all: {
      reason:
        'Field descriptions are paraphrased, not copied from the API reference (SIMPLIFICATIONS: explain).',
    },
  },
};
