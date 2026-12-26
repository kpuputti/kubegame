// The kubelet on each node: pulls images, starts containers, restarts them
// with exponential back-off, reports status and stops containers when a pod
// is deleted. Event wording matches fixtures/real/k8s (v1.37 kubelet).

import { netResolverFor } from '../netTools';
import { recordEvent, refOf } from '../events';
import {
  behaviourFor,
  findImage,
  fullyQualified,
  imageIdFor,
  LOG_STAMP,
  LOG_WORKER_PID,
  normaliseImageRef,
} from '../images';
import { podsOnNode, setCondition } from '../kinds/pod';
import { hashString, nextUint32 } from '../rng';
import { listObjects, putObject, removeObject } from '../store';
import { goDuration, toRfc3339 } from '../time';
import type { Container, ContainerRuntime, ContainerStatus, Node, Pod, PodRuntime, SimState } from '../types';

/**
 * Seconds a crashed container keeps showing as Terminated (STATUS "Error")
 * before the kubelet reports it as waiting in CrashLoopBackOff. Measured on
 * a v1.37 kind cluster (73-80s after each crash): see
 * fixtures/real/k8s/crashloop-timeline.txt.
 */
export const CRASH_STATUS_LAG_SECONDS = 75;
/** ErrImagePull shows for a few seconds before ImagePullBackOff. */
const ERR_IMAGE_PULL_SECONDS = 5;
const INITIAL_BACKOFF = 10;
/** The kubelet forgets a container's back-off after it has run cleanly for 10 minutes. */
const BACKOFF_RESET_SECONDS = 600;

function hex64(state: SimState): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += nextUint32(state.rng).toString(16).padStart(8, '0');
  return s;
}

/** nginx-style log timestamp: 2026/03/02 09:00:05 */
export function logStamp(simSeconds: number): string {
  return toRfc3339(simSeconds).replace('T', ' ').replace('Z', '').replace(/-/g, '/');
}

function containerRef(pod: Pod, c: Container) {
  return refOf(pod, `spec.containers{${c.name}}`);
}

function emit(
  state: SimState,
  pod: Pod,
  c: Container,
  reason: string,
  message: string,
  type: 'Normal' | 'Warning' = 'Normal',
  explain?: string,
) {
  recordEvent(state, {
    component: 'kubelet',
    object: containerRef(pod, c),
    reason,
    message,
    type,
    host: pod.spec.nodeName!,
    explain: explain ?? `kubelet on ${pod.spec.nodeName}: ${pod.metadata.name}/${c.name}: ${message}`,
  });
}

function nodeIP(node: Node): string {
  return node.status.addresses.find((a) => a.type === 'InternalIP')?.address ?? '';
}

function allocatePodIP(state: SimState, node: Node): string {
  const rt = state.nodeRuntime[node.metadata.name]!;
  const base = (node.spec.podCIDR ?? '10.244.0.0/24').split('/')[0]!.split('.').slice(0, 3).join('.');
  const ip = `${base}.${rt.nextPodIP}`;
  rt.nextPodIP = rt.nextPodIP >= 254 ? 2 : rt.nextPodIP + 1;
  return ip;
}

function initialStatus(c: Container): ContainerStatus {
  return {
    name: c.name,
    image: c.image,
    imageID: '',
    ready: false,
    started: false,
    restartCount: 0,
    state: { waiting: { reason: 'ContainerCreating' } },
    lastState: {},
  };
}

export function runKubelets(state: SimState): void {
  for (const node of listObjects(state, 'Node')) {
    const rt = state.nodeRuntime[node.metadata.name];
    if (!rt?.up) continue;
    for (const pod of podsOnNode(state, node.metadata.name)) syncPod(state, node, pod);
  }
}

/**
 * A kubelet sees a newly bound pod within milliseconds and reports its
 * containers as ContainerCreating, so `kubectl get pods` right after
 * `kubectl run` shows that rather than Pending (fixtures/real/k8s/crashloop-timeline.txt).
 * Called when controllers settle after a write; the real work waits for the next tick.
 */
export function acknowledgeNewPods(state: SimState): void {
  for (const node of listObjects(state, 'Node')) {
    if (!state.nodeRuntime[node.metadata.name]?.up) continue;
    for (const pod of podsOnNode(state, node.metadata.name)) {
      if (pod.status.containerStatuses || pod.metadata.deletionTimestamp !== undefined) continue;
      if (unmountableVolume(pod)) continue;
      pod.status.containerStatuses = pod.spec.containers.map(initialStatus);
      putObject(state, pod);
    }
  }
}

function syncPod(state: SimState, node: Node, pod: Pod): void {
  const before = JSON.stringify(pod.status);
  const rt: PodRuntime = (state.podRuntime[pod.metadata.uid] ??= { containers: {} });
  for (const c of pod.spec.containers) rt.containers[c.name] ??= { logs: [] };

  if (pod.metadata.deletionTimestamp !== undefined) {
    terminatePod(state, pod, rt);
    return;
  }
  if (pod.status.phase === 'Succeeded' || pod.status.phase === 'Failed') return;

  if (!rt.sandboxReady) {
    const problem = unmountableVolume(pod);
    if (problem) {
      waitForVolume(state, node, pod, rt, problem);
      if (JSON.stringify(pod.status) !== before) putObject(state, pod);
      return;
    }
    delete rt.mountRetry;
    rt.sandboxReady = true;
    pod.status.hostIP = nodeIP(node);
    pod.status.podIP = allocatePodIP(state, node);
    pod.status.startTime = state.time;
    pod.status.containerStatuses = pod.spec.containers.map(initialStatus);
    setCondition(pod, 'PodReadyToStartContainers', 'True', state.time);
    setCondition(pod, 'Initialized', 'True', state.time);
    // Containers whose image is already on the node start in the same tick.
  }

  pod.spec.containers.forEach((c, i) => {
    const cs = pod.status.containerStatuses![i]!;
    syncContainer(state, node, pod, c, cs, rt.containers[c.name]!);
  });
  updatePhase(pod);
  updateReadiness(state, pod);
  if (JSON.stringify(pod.status) !== before) putObject(state, pod);
}

/** Longest wait between volume mount retries (the kubelet's 2m2s cap). */
const MOUNT_RETRY_MAX_SECONDS = 122;

/**
 * A volume the kubelet can't set up. The simulator has no ConfigMap or Secret
 * objects, so those volumes fail unless optional (or the kube-root-ca.crt
 * ConfigMap every namespace has).
 */
function unmountableVolume(pod: Pod): { volume: string; message: string } | undefined {
  for (const v of pod.spec.volumes ?? []) {
    if (v.configMap && !v.configMap.optional && v.configMap.name !== 'kube-root-ca.crt') {
      return { volume: v.name, message: `configmap "${v.configMap.name ?? ''}" not found` };
    }
    if (v.secret && !v.secret.optional) {
      return { volume: v.name, message: `secret "${v.secret.secretName ?? ''}" not found` };
    }
  }
  return undefined;
}

/** The pod stays in ContainerCreating with no sandbox; FailedMount repeats with back-off. */
function waitForVolume(
  state: SimState,
  node: Node,
  pod: Pod,
  rt: PodRuntime,
  problem: { volume: string; message: string },
): void {
  const now = state.time;
  if (!pod.status.containerStatuses) {
    pod.status.hostIP = nodeIP(node);
    pod.status.startTime = now;
    pod.status.containerStatuses = pod.spec.containers.map(initialStatus);
    setCondition(pod, 'PodReadyToStartContainers', 'False', now);
    setCondition(pod, 'Initialized', 'True', now);
    updateReadiness(state, pod);
  }
  const retry = rt.mountRetry;
  if (retry && now < retry.next) return;
  const delay = retry ? Math.min(retry.delay * 2, MOUNT_RETRY_MAX_SECONDS) : 1;
  rt.mountRetry = { next: now + delay, delay };
  recordEvent(state, {
    component: 'kubelet',
    object: refOf(pod),
    reason: 'FailedMount',
    type: 'Warning',
    message: `MountVolume.SetUp failed for volume "${problem.volume}" : ${problem.message}`,
    host: node.metadata.name,
    explain: `kubelet on ${node.metadata.name}: can't mount volume "${problem.volume}" for ${pod.metadata.name} (${problem.message}); containers wait, retrying in ${delay}s`,
  });
}

function willRestart(pod: Pod, exitCode: number): boolean {
  const policy = pod.spec.restartPolicy ?? 'Always';
  return policy === 'Always' || (policy === 'OnFailure' && exitCode !== 0);
}

function syncContainer(
  state: SimState,
  node: Node,
  pod: Pod,
  c: Container,
  cs: ContainerStatus,
  crt: ContainerRuntime,
): void {
  const now = state.time;
  if (crt.specImage !== undefined && crt.specImage !== c.image) imageChanged(state, pod, c, cs, crt);
  crt.specImage = c.image;
  const behaviour = crt.behaviour ?? behaviourFor(state, c);

  if (cs.state.running) {
    const startedAt = cs.state.running.startedAt;
    if (crt.injectedCrash) {
      const { exitCode, message } = crt.injectedCrash;
      delete crt.injectedCrash;
      if (message) crt.logs.push(message);
      exitContainer(state, pod, c, cs, crt, exitCode);
      return;
    }
    if (behaviour.exitAfterSeconds !== undefined && now - startedAt >= behaviour.exitAfterSeconds) {
      crt.logs.push(...(behaviour.exitLogs ?? []));
      exitContainer(state, pod, c, cs, crt, behaviour.exitCode ?? 0);
      return;
    }
    if (!cs.ready && now - startedAt >= (behaviour.readyAfterSeconds ?? 0)) cs.ready = true;
    if (crt.backoffSeconds && now - startedAt >= BACKOFF_RESET_SECONDS) {
      delete crt.backoffSeconds;
      delete crt.backoffUntil;
    }
    return;
  }

  if (cs.state.terminated) {
    const t = cs.state.terminated;
    if (!willRestart(pod, t.exitCode)) return;
    if (crt.backoffUntil === undefined || now >= crt.backoffUntil) {
      startContainer(state, node, pod, c, cs, crt, true);
    } else if (now - t.finishedAt >= CRASH_STATUS_LAG_SECONDS) {
      cs.lastState = { terminated: t };
      cs.state = {
        waiting: {
          reason: 'CrashLoopBackOff',
          message: `back-off ${goDuration(crt.backoffUntil - t.finishedAt)} restarting failed container=${c.name} pod=${pod.metadata.name}_${pod.metadata.namespace ?? 'default'}(${pod.metadata.uid})`,
        },
      };
    }
    return;
  }

  const waiting = cs.state.waiting!;
  if (waiting.reason === 'CrashLoopBackOff') {
    if (crt.backoffUntil === undefined || now >= crt.backoffUntil) {
      // Move lastState back so startContainer records it correctly.
      cs.state = { terminated: cs.lastState.terminated! };
      startContainer(state, node, pod, c, cs, crt, true);
    }
    return;
  }

  // ContainerCreating / ErrImagePull / ImagePullBackOff: make sure the image is there.
  if (waiting.reason === 'ErrImagePull' || waiting.reason === 'ImagePullBackOff') {
    if (crt.backoffUntil !== undefined && now < crt.backoffUntil) {
      if (
        waiting.reason === 'ErrImagePull' &&
        now - (crt.backoffUntil - (crt.backoffSeconds ?? 0)) >= ERR_IMAGE_PULL_SECONDS
      ) {
        cs.state = {
          waiting: { reason: 'ImagePullBackOff', message: `Back-off pulling image "${c.image}"` },
        };
        emit(
          state,
          pod,
          c,
          'BackOff',
          `Back-off pulling image "${c.image}"`,
          'Normal',
          `kubelet on ${node.metadata.name}: image pull for ${pod.metadata.name} failed, waiting ${crt.backoffSeconds}s before retrying`,
        );
        emit(state, pod, c, 'Failed', 'Error: ImagePullBackOff', 'Warning');
      }
      return;
    }
  }
  const ready = ensureImage(state, node, pod, c, cs, crt);
  if (ready) startContainer(state, node, pod, c, cs, crt, false);
}

/**
 * The Pod's image was changed in place (the one container field a Pod update
 * may change). Back-offs are kept per image, so the new image is tried at
 * once. A running container is killed and started again with the new image
 * (fixtures/real/k8s/pod-image-change.txt).
 */
function imageChanged(
  state: SimState,
  pod: Pod,
  c: Container,
  cs: ContainerStatus,
  crt: ContainerRuntime,
): void {
  delete crt.pullingUntil;
  delete crt.backoffUntil;
  delete crt.backoffSeconds;
  delete crt.pullFailures;
  delete crt.behaviour;
  const now = state.time;
  if (cs.state.running) {
    emit(
      state,
      pod,
      c,
      'Killing',
      `Container ${c.name} definition changed, will be restarted`,
      'Normal',
      `kubelet on ${pod.spec.nodeName}: the image of ${pod.metadata.name}/${c.name} changed, restarting it with ${c.image}`,
    );
    cs.state = {
      terminated: {
        exitCode: 0,
        reason: 'Completed',
        startedAt: cs.state.running.startedAt,
        finishedAt: now,
        ...(cs.containerID ? { containerID: cs.containerID } : {}),
      },
    };
  } else if (cs.state.waiting?.reason === 'CrashLoopBackOff' && cs.lastState.terminated) {
    cs.state = { terminated: cs.lastState.terminated };
  }
  if (cs.state.terminated) {
    cs.lastState = { terminated: cs.state.terminated };
    crt.previousLogs = crt.logs;
    crt.logs = [];
    // RESTARTS counts the new container once it starts; a failing pull leaves it as it was.
    crt.restartOnStart = true;
  }
  // Container ID and Image ID keep showing the old container until the new one starts.
  cs.state = { waiting: { reason: 'ContainerCreating' } };
  cs.image = c.image;
  cs.ready = false;
  cs.started = false;
}

function pullSeconds(state: SimState, sizeBytes: number): number {
  return Math.max(1, Math.round(state.config.imagePullSeconds * Math.min(2, sizeBytes / 60_000_000)));
}

/** Ticks a pull takes: a re-pull of a present image or a missing tag (the registry answers 404 at once) take 1. */
function pullTicks(state: SimState, c: Container, present: boolean): number {
  const info = findImage(state, c.image);
  if (present || !info) return 1;
  return pullSeconds(state, info.sizeBytes);
}

/** Go's time.Duration formatting for whole milliseconds: "412ms", "2.251s". */
function millisDuration(ms: number): string {
  const m = Math.max(1, Math.round(ms));
  if (m < 1000) return `${m}ms`;
  return `${(m / 1000).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}s`;
}

/**
 * containerd's error for an image the registry doesn't have. Docker Hub
 * answers an unknown repository with "pull access denied"; an unknown tag of
 * a known repository, or anything on another registry (a plain registry
 * returns 404), is "not found" (fixtures/real/k8s/pod-bad-repo.txt).
 */
function pullFailure(state: SimState, image: string): string {
  const full = fullyQualified(image);
  const repo = full.replace(/[:@][^:/@]+$/, '');
  const known = Object.keys(state.images).some((ref) => fullyQualified(ref).startsWith(`${repo}:`));
  if (repo.startsWith('docker.io/') && !known) {
    return `failed to pull and unpack image "${full}": failed to resolve reference "${full}": pull access denied, repository does not exist or may require authorization: server message: insufficient_scope: authorization failed`;
  }
  return `rpc error: code = NotFound desc = failed to pull and unpack image "${full}": failed to resolve reference "${full}": ${full}: not found`;
}

/** Returns true when the image is on the node and the container can start now. */
function ensureImage(
  state: SimState,
  node: Node,
  pod: Pod,
  c: Container,
  cs: ContainerStatus,
  crt: ContainerRuntime,
): boolean {
  const now = state.time;
  const nrt = state.nodeRuntime[node.metadata.name]!;
  const ref = normaliseImageRef(c.image);
  const present = nrt.images.includes(ref);
  const policy = c.imagePullPolicy ?? 'IfNotPresent';
  // A pull that already started finishes as a pull, even if another pod brought the image meanwhile.
  if (present && policy !== 'Always' && crt.pullingUntil === undefined) {
    emit(
      state,
      pod,
      c,
      'Pulled',
      `Container image "${c.image}" already present on machine and can be accessed by the pod`,
    );
    return true;
  }
  if (policy === 'Never') {
    cs.state = {
      waiting: {
        reason: 'ErrImageNeverPull',
        message: `Container image "${c.image}" is not present with pull policy of Never`,
      },
    };
    return false;
  }
  if (crt.pullingUntil === undefined) {
    crt.pullingUntil = now + pullTicks(state, c, present);
    emit(
      state,
      pod,
      c,
      'Pulling',
      `Pulling image "${c.image}"`,
      'Normal',
      `kubelet on ${node.metadata.name}: ${c.image} is not on this node yet, pulling it from the registry`,
    );
    if (
      cs.state.waiting?.reason !== 'ContainerCreating' &&
      cs.state.waiting?.reason !== 'ImagePullBackOff' &&
      cs.state.waiting?.reason !== 'ErrImagePull'
    ) {
      cs.state = { waiting: { reason: 'ContainerCreating' } };
    }
    return false;
  }
  if (now < crt.pullingUntil) return false;
  const pullStarted = crt.pullingUntil - pullTicks(state, c, present);
  delete crt.pullingUntil;
  const info = findImage(state, c.image);
  if (!info) {
    const message = `Failed to pull image "${c.image}": ${pullFailure(state, c.image)}`;
    emit(
      state,
      pod,
      c,
      'Failed',
      message,
      'Warning',
      `kubelet on ${node.metadata.name}: the registry has no image ${c.image}`,
    );
    emit(state, pod, c, 'Failed', 'Error: ErrImagePull', 'Warning');
    cs.state = {
      waiting: { reason: 'ErrImagePull', message: message.replace(/^Failed to pull image "[^"]*": /, '') },
    };
    crt.pullFailures = (crt.pullFailures ?? 0) + 1;
    crt.backoffSeconds = crt.backoffSeconds
      ? Math.min(crt.backoffSeconds * 2, state.config.maxBackoffSeconds)
      : INITIAL_BACKOFF;
    crt.backoffUntil = now + crt.backoffSeconds;
    return false;
  }
  if (!present) nrt.images.push(ref);
  // The kubelet reports pull times to the millisecond ("in 2.251s").
  const took = millisDuration(
    (now - pullStarted) * 1000 - (hashString(`${pod.metadata.uid}/${c.name}`) % 900),
  );
  emit(
    state,
    pod,
    c,
    'Pulled',
    `Successfully pulled image "${c.image}" in ${took} (${took} including waiting). Image size: ${info.sizeBytes} bytes.`,
  );
  delete crt.backoffSeconds;
  delete crt.backoffUntil;
  return true;
}

function startContainer(
  state: SimState,
  node: Node,
  pod: Pod,
  c: Container,
  cs: ContainerStatus,
  crt: ContainerRuntime,
  restart: boolean,
): void {
  const now = state.time;
  if (crt.restartOnStart) {
    delete crt.restartOnStart;
    cs.restartCount += 1;
  }
  if (restart) {
    if (cs.state.terminated) cs.lastState = { terminated: cs.state.terminated };
    cs.restartCount += 1;
    crt.previousLogs = crt.logs;
    if ((c.imagePullPolicy ?? 'IfNotPresent') === 'Always') {
      emit(state, pod, c, 'Pulling', `Pulling image "${c.image}"`);
      const size = findImage(state, c.image)?.sizeBytes ?? 0;
      emit(
        state,
        pod,
        c,
        'Pulled',
        `Successfully pulled image "${c.image}" in 1s (1s including waiting). Image size: ${size} bytes.`,
      );
    } else {
      emit(
        state,
        pod,
        c,
        'Pulled',
        `Container image "${c.image}" already present on machine and can be accessed by the pod`,
      );
    }
  }
  const behaviour = behaviourFor(state, c, netResolverFor(state, pod.metadata.namespace ?? 'default'));
  if (behaviour.usesNetwork) crt.behaviour = behaviour;
  else delete crt.behaviour;
  emit(
    state,
    pod,
    c,
    'Created',
    'Container created',
    'Normal',
    `kubelet on ${node.metadata.name}: creating container ${c.name} for ${pod.metadata.name}${restart ? ` (restart #${cs.restartCount})` : ''}`,
  );
  emit(state, pod, c, 'Started', 'Container started');
  cs.state = { running: { startedAt: now } };
  cs.containerID = `containerd://${hex64(state)}`;
  cs.image = fullyQualified(c.image);
  cs.imageID = imageIdFor(state, c.image);
  cs.started = true;
  cs.ready = (behaviour.readyAfterSeconds ?? 0) === 0;
  crt.startedAt = now;
  const stamp = logStamp(now);
  const cpus = Number.parseInt(node.status.capacity.cpu, 10) || 1;
  crt.logs = behaviour.startupLogs.flatMap((l) => {
    const line = l.replaceAll(LOG_STAMP, stamp);
    if (!line.includes(LOG_WORKER_PID)) return [line];
    return Array.from({ length: cpus }, (_, i) => line.replace(LOG_WORKER_PID, String(29 + i)));
  });
}

function exitContainer(
  state: SimState,
  pod: Pod,
  c: Container,
  cs: ContainerStatus,
  crt: ContainerRuntime,
  exitCode: number,
  reason?: string,
): void {
  const now = state.time;
  const startedAt = cs.state.running?.startedAt ?? now;
  cs.state = {
    terminated: {
      exitCode,
      reason: reason ?? (exitCode === 0 ? 'Completed' : 'Error'),
      startedAt,
      finishedAt: now,
      ...(cs.containerID ? { containerID: cs.containerID } : {}),
    },
  };
  cs.ready = false;
  cs.started = false;
  if (willRestart(pod, exitCode) && pod.metadata.deletionTimestamp === undefined) {
    if (crt.backoffSeconds === undefined) {
      // First failure: restart right away and arm the back-off.
      crt.backoffSeconds = INITIAL_BACKOFF;
      crt.backoffUntil = now;
    } else {
      crt.backoffUntil = now + crt.backoffSeconds;
      emit(
        state,
        pod,
        c,
        'BackOff',
        `Back-off restarting failed container ${c.name} in pod ${pod.metadata.name}_${pod.metadata.namespace ?? 'default'}(${pod.metadata.uid})`,
        'Warning',
        `kubelet on ${pod.spec.nodeName}: ${pod.metadata.name}/${c.name} exited with code ${exitCode}; waiting ${crt.backoffSeconds}s before restart #${cs.restartCount + 1}`,
      );
      crt.backoffSeconds = Math.min(crt.backoffSeconds * 2, state.config.maxBackoffSeconds);
    }
  } else {
    recordExitLog(state, pod, c, exitCode);
  }
}

function recordExitLog(state: SimState, pod: Pod, c: Container, exitCode: number) {
  // Not a Kubernetes Event: just the reasoning log.
  state.log.push({
    time: state.time,
    tick: state.tick,
    component: 'kubelet',
    reason: exitCode === 0 ? 'Completed' : 'Failed',
    message: `kubelet on ${pod.spec.nodeName}: ${pod.metadata.name}/${c.name} exited with code ${exitCode} (restartPolicy ${pod.spec.restartPolicy ?? 'Always'}: not restarting)`,
    type: exitCode === 0 ? 'Normal' : 'Warning',
    object: containerRef(pod, c),
    ...(pod.spec.nodeName ? { node: pod.spec.nodeName } : {}),
  });
}

function updatePhase(pod: Pod): void {
  const statuses = pod.status.containerStatuses ?? [];
  const policy = pod.spec.restartPolicy ?? 'Always';
  const allDone = statuses.every(
    (s) =>
      s.state.terminated &&
      !(policy === 'Always' || (policy === 'OnFailure' && s.state.terminated.exitCode !== 0)),
  );
  if (statuses.length && allDone) {
    pod.status.phase = statuses.every((s) => s.state.terminated!.exitCode === 0) ? 'Succeeded' : 'Failed';
    return;
  }
  const runningOrRestarting = statuses.some(
    (s) => s.state.running || s.state.terminated || s.restartCount > 0 || s.lastState.terminated,
  );
  pod.status.phase = runningOrRestarting ? 'Running' : 'Pending';
}

export function updateReadiness(state: SimState, pod: Pod): void {
  const statuses = pod.status.containerStatuses ?? [];
  const unready = statuses.filter((s) => !s.ready).map((s) => s.name);
  if (pod.status.phase === 'Succeeded' || pod.status.phase === 'Failed') {
    setCondition(pod, 'PodReadyToStartContainers', 'False', state.time);
    setCondition(pod, 'Ready', 'False', state.time, { reason: 'PodCompleted' });
    setCondition(pod, 'ContainersReady', 'False', state.time, { reason: 'PodCompleted' });
    return;
  }
  if (unready.length === 0 && statuses.length > 0) {
    setCondition(pod, 'Ready', 'True', state.time);
    setCondition(pod, 'ContainersReady', 'True', state.time);
  } else {
    const message = `containers with unready status: [${unready.join(' ')}]`;
    setCondition(pod, 'Ready', 'False', state.time, { reason: 'ContainersNotReady', message });
    setCondition(pod, 'ContainersReady', 'False', state.time, { reason: 'ContainersNotReady', message });
  }
}

function terminatePod(state: SimState, pod: Pod, rt: PodRuntime): void {
  const now = state.time;
  const statuses = pod.status.containerStatuses ?? [];
  const graceEnd = pod.metadata.deletionTimestamp!;
  let anyRunning = false;
  pod.spec.containers.forEach((c, i) => {
    const cs = statuses[i];
    if (!cs?.state.running) return;
    const crt = rt.containers[c.name]!;
    const behaviour = crt.behaviour ?? behaviourFor(state, c);
    if (crt.sigtermAt === undefined) {
      crt.sigtermAt = now;
      emit(
        state,
        pod,
        c,
        'Killing',
        `Stopping container ${c.name}`,
        'Normal',
        `kubelet on ${pod.spec.nodeName}: ${pod.metadata.name} is being deleted, sending SIGTERM to ${c.name} (grace period ${pod.metadata.deletionGracePeriodSeconds ?? 30}s)`,
      );
    }
    if (behaviour.ignoresSigterm && now < graceEnd) {
      anyRunning = true;
      return;
    }
    // Processes that handle SIGTERM (nginx, most servers) exit well within a second.
    const killed = behaviour.ignoresSigterm;
    cs.state = {
      terminated: {
        exitCode: killed ? 137 : 0,
        reason: killed ? 'Error' : 'Completed',
        startedAt: cs.state.running.startedAt,
        finishedAt: now,
        ...(cs.containerID ? { containerID: cs.containerID } : {}),
      },
    };
    cs.ready = false;
    cs.started = false;
  });
  if (anyRunning) {
    updateReadiness(state, pod);
    putObject(state, pod);
    return;
  }
  // All containers stopped: the kubelet confirms and the pod object goes away.
  removeObject(state, pod);
  delete state.podRuntime[pod.metadata.uid];
}
