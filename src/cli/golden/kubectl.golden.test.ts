// Golden tests: replay the Kubernetes story from scripts/capture-fixtures.sh
// against a kind-like simulated cluster and compare every kubectl command's
// output with fixtures/real/k8s/. Known, justified differences are listed in
// KNOWN_DIFFERENCES (each backed by docs/SIMPLIFICATIONS.md).

import { beforeAll, describe, expect, it } from 'vitest';
import { killNode, restoreNode } from '../../sim/faults';
import { createState } from '../../sim/state';
import { getObject, listObjects } from '../../sim/store';
import { advance, advanceUntil } from '../../sim/tick';
import type { Pod, SimState } from '../../sim/types';
import { runKubectl } from '../kubectl/index';
import { tokenize } from '../tokenize';
import { realFixture } from './fixtures';
import { parseFixture, type FixtureBlock } from './normalize';
import { normalizeK8s } from './normalizeK8s';
import { KNOWN_DIFFERENCES } from './kubectlKnownDifferences';

const MANIFESTS = import.meta.glob('/fixtures/manifests/**/*.yaml', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** Memory of the capture machine's kind nodes (16341604Ki). */
const MEMORY_MI = 16341604 / 1024;
/** Scenarios where node names matter (everything else maps workers to <worker>). */
const NODE_SCENARIOS = new Set(['get-nodes', 'describe-node', 'kube-system']);

interface Ran {
  command: string;
  expected: FixtureBlock;
  output: string;
  exitCode: number;
}

class Story {
  state: SimState;
  readonly ran = new Map<string, Ran[]>();
  private readonly fixtures = new Map<string, FixtureBlock[]>();

  constructor() {
    const files: Record<string, string> = {};
    for (const [path, content] of Object.entries(MANIFESTS)) {
      files[path.replace('/fixtures/manifests/', '')] = content;
    }
    this.state = createState({
      seed: 'golden',
      files,
      nodes: [
        // kind nodes on the capture machine had 8 CPUs (nginx starts one worker per CPU).
        { name: 'kubegame-control-plane', controlPlane: true, cpu: 8, memoryMi: MEMORY_MI },
        { name: 'kubegame-worker', cpu: 8, memoryMi: MEMORY_MI },
        { name: 'kubegame-worker2', cpu: 8, memoryMi: MEMORY_MI },
      ],
    });
  }

  private run(cmd: string): { output: string; exitCode: number } {
    const t = tokenize(`kubectl ${cmd}`);
    if (!t.ok) throw new Error(`cannot tokenize ${cmd}: ${t.error}`);
    const r = runKubectl(this.state, t.words.slice(1));
    this.state = r.state;
    return { output: r.output.map((o) => o.text).join('\n'), exitCode: r.exitCode };
  }

  /** Run a captured command and record it against the next block of the scenario's fixture. */
  kc(scenario: string, cmd: string): void {
    let blocks = this.fixtures.get(scenario);
    if (!blocks) {
      blocks = parseFixture(realFixture(`k8s/${scenario}`));
      this.fixtures.set(scenario, blocks);
    }
    const ran = this.ran.get(scenario) ?? [];
    const expected = blocks[ran.length];
    if (!expected) throw new Error(`${scenario}: no fixture block for "kubectl ${cmd}"`);
    // Generated Pod names differ between the capture and the sim, so compare commands with names normalized.
    if (
      expected.command !== `kubectl ${cmd}` &&
      normalizeK8s(expected.command) !== normalizeK8s(`kubectl ${cmd}`)
    ) {
      throw new Error(`${scenario}: story out of sync: "kubectl ${cmd}" vs fixture "${expected.command}"`);
    }
    ran.push({ command: cmd, expected, ...this.run(cmd) });
    this.ran.set(scenario, ran);
  }

  /** Run a command whose output wasn't captured. */
  k(cmd: string): void {
    this.run(cmd);
  }

  sleep(seconds: number): void {
    this.state = advance(this.state, seconds).state;
  }

  until(done: (s: SimState) => boolean, max = 600): void {
    this.state = advanceUntil(this.state, done, max).state;
  }

  pod(name: string): Pod | undefined {
    return getObject(this.state, 'Pod', name);
  }

  waitReady(...names: string[]): void {
    this.until((s) =>
      names.every((n) =>
        getObject(s, 'Pod', n)?.status.conditions?.some((c) => c.type === 'Ready' && c.status === 'True'),
      ),
    );
  }

  waitRestarts(name: string, min: number): void {
    this.until((s) => (getObject(s, 'Pod', name)?.status.containerStatuses?.[0]?.restartCount ?? 0) >= min);
  }

  waitWaitingReason(name: string, reason: string): void {
    this.until(
      (s) => getObject(s, 'Pod', name)?.status.containerStatuses?.[0]?.state.waiting?.reason === reason,
    );
  }

  rolloutStatus(deployment: string): void {
    this.k(`rollout status deployment/${deployment} --timeout=120s`);
  }

  docker(action: 'stop' | 'start', node: string): void {
    const draft = structuredClone(this.state);
    if (action === 'stop') killNode(draft, node);
    else restoreNode(draft, node);
    this.state = draft;
  }
}

/** The k8s part of scripts/capture-fixtures.sh, step by step. */
function playStory(s: Story): void {
  // cluster basics
  s.kc('cluster-info', 'cluster-info');
  s.kc('version', 'version');
  s.kc('get-nodes', 'get nodes');
  s.kc('get-nodes', 'get nodes -o wide');
  s.kc('get-nodes', 'get nodes --show-labels');
  s.kc('kube-system', 'get pods -n kube-system');
  s.kc('kube-system', 'get pods -n kube-system -o wide');
  s.kc('describe-node', 'describe node kubegame-worker');
  s.kc('empty', 'get pods');
  s.kc('empty', 'get deployments');
  s.kc('empty', 'get pods -A -l app=nothing');

  // kubectl run and pods
  s.kc('run', 'run hello-run --image=nginx:1.27');
  s.kc('run', 'run hello-run --image=nginx:1.27');
  s.kc('run', 'run labelled --image=nginx:1.27 --labels=app=shop,tier=frontend --port=80');
  s.kc('run', "run once --image=busybox:1.37 --restart=Never -- echo 'hi there'");
  s.kc('run-dry-run', 'run dry --image=nginx:1.27 --dry-run=client -o yaml');
  s.waitReady('hello-run', 'labelled');
  s.sleep(3);
  s.kc('get-pods', 'get pods');
  s.kc('get-pods', 'get pods -o wide');
  s.kc('get-pods', 'get pods --show-labels');
  s.kc('get-pods', 'get pods -l app=shop');
  s.kc('get-pods', "get pods -l 'tier in (frontend,backend)'");
  s.kc('get-pods', 'get pods -l app!=shop');
  s.kc('get-pods', 'get pod hello-run');
  s.kc('get-pods', 'get pod hello-run labelled');
  s.kc('get-pods', 'get pods hello-run -o name');
  s.kc('get-pod-yaml', 'get pod hello-run -o yaml');
  s.kc('get-pod-json', 'get pod hello-run -o json');
  s.kc('describe-pod', 'describe pod hello-run');
  s.kc('logs', 'logs once');
  s.kc('logs', 'logs hello-run');
  s.kc('label', 'label pod hello-run env=dev');
  s.kc('label', 'label pod hello-run env=prod');
  s.kc('label', 'label pod hello-run env=prod --overwrite');
  s.kc('label', 'label pod hello-run env-');
  s.kc('label', 'get pod hello-run --show-labels');

  // apply / create a pod manifest
  s.kc('apply-pod', 'apply -f hello-pod.yaml');
  s.kc('apply-pod', 'apply -f hello-pod.yaml');
  s.waitReady('hello');
  s.kc('apply-pod', 'apply -f errors/pod-update.yaml');
  s.kc('create', 'create -f hello-pod.yaml');
  s.kc('delete', 'delete pod hello');
  s.kc('delete', 'delete pod hello');
  s.kc('delete', 'delete -f hello-pod.yaml');
  s.kc('delete', 'delete pod hello-run labelled once');
  s.kc('delete', 'get pods');

  // errors
  s.kc('errors', 'get foo');
  s.kc('errors', 'get pod nope');
  s.kc('errors', 'get pods --colour=always');
  s.kc('errors', 'describe pod nope');
  s.kc('errors', 'logs nope');
  s.kc('errors', 'apply -f errors/invalid-yaml.yaml');
  s.kc('errors', 'apply -f errors/missing-image.yaml');
  s.kc('errors', 'apply -f errors/missing-selector.yaml');
  s.kc('errors', 'apply -f errors/selector-mismatch.yaml');
  s.kc('errors', 'apply -f errors/unknown-field.yaml');
  s.kc('errors', 'apply -f errors/wrong-apiversion.yaml');
  s.kc('errors', 'apply -f does-not-exist.yaml');
  s.kc('errors', 'scale deployment nope --replicas=2');
  s.kc('errors', 'run');
  s.kc('errors', 'run Bad --image=nginx:1.27');
  s.kc('errors', 'create deployment');
  s.kc('errors', 'scale deployment web');
  s.kc('errors', 'frobnicate');

  // lifecycle
  s.kc('lifecycle', 'apply -f lifecycle.yaml');
  s.sleep(4);
  s.kc('lifecycle', 'get pods');
  s.waitReady('slow-stop-pod');
  s.waitRestarts('crash-pod', 1);
  s.kc('lifecycle', 'get pods');
  s.waitWaitingReason('badimage-pod', 'ImagePullBackOff');
  s.waitRestarts('crash-pod', 3);
  s.waitWaitingReason('crash-pod', 'CrashLoopBackOff');
  s.kc('lifecycle', 'get pods');
  s.kc('lifecycle', 'get pods -o wide');
  s.kc('describe-pod-pending', 'describe pod pending-pod');
  s.kc('describe-pod-creating', 'describe pod creating-pod');
  s.kc('describe-pod-crash', 'describe pod crash-pod');
  s.kc('describe-pod-badimage', 'describe pod badimage-pod');
  s.kc('describe-pod-completed', 'describe pod complete-pod');
  s.kc('describe-pod-failed', 'describe pod failed-pod');
  s.kc('logs', 'logs crash-pod');
  s.kc('logs', 'logs crash-pod --previous');
  s.kc('logs', 'logs complete-pod');
  s.kc('logs', 'logs complete-pod --previous');
  s.kc('logs', 'logs creating-pod');
  s.kc('logs', 'logs pending-pod');
  s.kc('logs', 'logs badimage-pod');
  s.kc('get-pod-yaml-crash', 'get pod crash-pod -o yaml');
  s.kc('lifecycle', 'delete pod slow-stop-pod --wait=false');
  s.sleep(1);
  s.kc('lifecycle', 'get pods');
  s.kc('describe-pod-terminating', 'describe pod slow-stop-pod');
  s.kc('lifecycle', 'delete -f lifecycle.yaml --wait=false');
  s.k('delete pods --all --force --grace-period=0');
  s.sleep(3);

  // deployments
  s.kc('create-deployment', 'create deployment web --image=nginx:1.27 --replicas=3 --port=80');
  s.kc('create-deployment', 'create deployment web --image=nginx:1.27');
  s.kc('create-deployment', 'create deployment api --image=nginx:1.27 --dry-run=client -o yaml');
  s.kc('get-deployments', 'get deployments');
  s.sleep(1);
  s.kc('get-deployments', 'get deploy web');
  s.rolloutStatus('web');
  s.kc('get-deployments', 'get deployments');
  s.kc('get-deployments', 'get deployments -o wide');
  s.kc('get-deployments', 'get deployment web --show-labels');
  s.kc('get-deployment-yaml', 'get deployment web -o yaml');
  s.kc('get-replicasets', 'get replicasets');
  s.kc('get-replicasets', 'get rs -o wide');
  s.kc('get-replicasets', 'get rs --show-labels');
  s.kc('get-replicaset-yaml', 'get rs -l app=web -o yaml');
  s.kc('get-pods-deployment', 'get pods');
  s.kc('get-pods-deployment', 'get pods -o wide');
  s.kc('get-pods-deployment', 'get pods --show-labels');
  s.kc('describe-deployment', 'describe deployment web');
  s.kc('describe-replicaset', 'describe rs -l app=web');
  s.kc('logs', 'logs deployment/web');

  // self-healing
  const first = listObjects(s.state, 'Pod')
    .filter((p) => p.metadata.labels?.app === 'web')
    .map((p) => p.metadata.name)
    .sort()[0]!;
  s.k(`delete pod ${first} --wait=false`);
  s.sleep(1);
  s.kc('self-healing', 'get pods');
  s.sleep(8);
  s.kc('self-healing', 'get pods');
  s.kc('self-healing', 'get events --field-selector involvedObject.kind=ReplicaSet');

  // scale
  s.kc('scale', 'scale deployment web --replicas=5');
  s.sleep(1);
  s.kc('scale', 'get pods');
  s.kc('scale', 'get deployment web');
  s.rolloutStatus('web');
  s.kc('scale', 'get deployment web');
  s.kc('scale', 'scale deployment/web --replicas=2');
  s.sleep(1);
  s.kc('scale', 'get pods');
  s.sleep(3);
  s.kc('scale', 'scale deployment web --replicas=0');
  s.sleep(3);
  s.kc('scale', 'get deployment web');
  s.kc('scale', 'get pods');
  s.kc('scale', 'scale deployment web --replicas=3');
  s.rolloutStatus('web');

  // rolling update
  s.kc('rollout', 'rollout history deployment/web');
  s.kc('rollout', 'set image deployment/web nginx=nginx:1.28');
  s.kc('rollout', 'rollout status deployment/web --timeout=120s');
  s.kc('rollout', 'get rs');
  s.kc('rollout', 'get pods');
  s.kc('rollout', 'rollout history deployment/web');
  s.kc('rollout', "annotate deployment/web 'kubernetes.io/change-cause=update nginx to 1.28' --overwrite");
  s.kc('rollout', 'rollout history deployment/web');
  s.kc('rollout', 'rollout history deployment/web --revision=2');
  s.kc('rollout', 'set image deployment/web nginx=nginx:9.99-does-not-exist');
  s.kc('rollout', 'rollout status deployment/web --timeout=20s');
  s.kc('rollout', 'get pods');
  s.kc('rollout', 'get rs');
  s.kc('rollout', 'get deployment web');
  s.kc('describe-deployment-stuck', 'describe deployment web');
  s.kc('rollout', 'rollout undo deployment/web');
  s.kc('rollout', 'rollout status deployment/web --timeout=120s');
  s.kc('rollout', 'rollout history deployment/web');
  s.kc('rollout', 'rollout undo deployment/web --to-revision=1');
  s.rolloutStatus('web');
  s.kc('rollout', 'rollout history deployment/web');
  s.kc('rollout', 'rollout undo deployment/web --to-revision=42');
  s.kc('rollout', 'rollout restart deployment/web');
  s.rolloutStatus('web');
  s.kc('rollout', 'rollout history deployment/web');
  s.kc('rollout', 'get rs');
  s.kc('rollout', 'set image deployment/web wrong=nginx:1.28');
  s.kc('rollout', 'rollout pause deployment/web');
  s.kc('rollout', 'rollout resume deployment/web');

  // apply a deployment
  s.k('delete deployment web');
  s.sleep(2);
  s.kc('apply-deployment', 'apply -f web-deployment.yaml');
  s.kc('apply-deployment', 'apply -f web-deployment.yaml');
  s.kc('apply-deployment', 'apply -f web-deployment-4.yaml');
  s.kc('apply-deployment', 'apply -f errors/immutable-selector.yaml');
  s.kc('apply-deployment', 'get deployment web');
  s.rolloutStatus('web');
  s.kc('apply-deployment', 'get deployment web -o yaml');
  s.kc('apply-multi', 'apply -f web-all.yaml');
  s.kc('apply-multi', 'apply -f web-all.yaml');

  // services
  s.kc('expose', 'expose deployment web --port=80 --target-port=80');
  s.kc('expose', 'expose deployment web --port=80');
  s.kc('expose', 'expose deployment web --port=80 --type=NodePort --name=web-public');
  s.kc('expose', 'expose pod nope --port=80');
  s.sleep(3);
  s.kc('get-services', 'get services');
  s.kc('get-services', 'get svc -o wide');
  s.kc('get-services', 'get svc web');
  s.kc('get-service-yaml', 'get svc web -o yaml');
  s.kc('get-service-yaml', 'get svc web-public -o yaml');
  s.kc('describe-service', 'describe service web');
  s.kc('describe-service', 'describe service web-public');
  s.kc('get-endpoints', 'get endpoints');
  s.kc('get-endpoints', 'get endpoints web');
  s.kc('get-endpoints', 'get endpointslices');
  s.kc('get-endpoints', 'get endpointslices -l kubernetes.io/service-name=web -o yaml');
  s.kc('describe-endpoints', 'describe endpoints web');
  s.kc(
    'dns',
    'run dns-test --image=busybox:1.37 --restart=Never --rm -i -- nslookup web.default.svc.cluster.local',
  );
  s.kc('dns', 'run curl-test --image=busybox:1.37 --restart=Never --rm -i -- wget -qO- -T 5 http://web');
  s.kc(
    'dns',
    'run curl-test2 --image=busybox:1.37 --restart=Never --rm -i -- wget -qO- -T 5 http://web.default.svc.cluster.local',
  );
  s.kc('service-no-endpoints', 'create service clusterip lonely --tcp=80:80');
  s.sleep(2);
  s.kc('service-no-endpoints', 'get endpoints lonely');
  s.kc('service-no-endpoints', 'describe service lonely');
  s.kc('get-all', 'get all');

  // events and explain
  s.kc('get-events', 'get events');
  s.kc('get-events', 'get events --field-selector type=Warning');
  s.kc('explain', 'explain pod');
  s.kc('explain', 'explain deployment.spec.replicas');
  s.kc('explain', 'explain pod.spec.containers.image');
  s.kc('explain', 'explain service.spec.type');

  // cascading delete
  s.kc('delete-cascade', 'delete deployment web');
  s.kc('delete-cascade', 'get pods');
  s.kc('delete-cascade', 'get rs');
  s.kc('delete-cascade', 'delete service web web-public lonely');
  s.kc('delete-cascade', 'delete -f web-all.yaml');
  s.until((st) => listObjects(st, 'Pod').length === 0, 90);

  // a connection to a Service with no endpoints, with only `kubernetes` left
  s.kc('service-no-endpoints-connect', 'create service clusterip lonely --tcp=80:8080');
  s.kc(
    'service-no-endpoints-connect',
    'run test --image=busybox:1.37 --rm -i --restart=Never -- wget -qO- -T 5 http://lonely',
  );
  s.kc('service-no-endpoints-connect', 'get endpointslices');
  s.k('delete service lonely');

  // crash loop timeline: status every 5s for ~7 minutes
  s.k('run crashloop --image=busybox:1.37 -- sh -c \'echo "crashing"; exit 1\'');
  for (let i = 0; i < 84; i++) {
    s.kc('crashloop-timeline', 'get pod crashloop');
    s.sleep(5);
  }
  s.kc('crashloop-timeline', 'describe pod crashloop');
  s.kc('crashloop-timeline', "get pod crashloop -o 'jsonpath={.status.containerStatuses[0].state}'");
  s.k('delete pod crashloop --grace-period=0 --force');

  // changing a Pod's image in place (captured by hand for lesson 6)
  s.kc('pod-image-change', 'apply -f fixme-bad.yaml');
  s.sleep(78);
  s.kc('pod-image-change', 'get pod fixme');
  s.kc('pod-image-change', 'apply -f fixme-good.yaml');
  s.sleep(3);
  s.kc('pod-image-change', 'get pod fixme');
  s.sleep(5);
  s.kc('pod-image-change', 'describe pod fixme');
  s.kc('pod-image-change', 'run running --image=nginx:1.27');
  s.sleep(28);
  s.kc('pod-image-change', 'set image pod/running running=nginx:1.28');
  s.sleep(8);
  s.kc('pod-image-change', 'get pod running');
  s.kc('pod-image-change', 'describe pod running');
  s.k('delete pod fixme running --grace-period=0 --force');
  s.kc('pod-bad-repo', 'run t2 --image=ngnix:1.27');
  s.sleep(51);
  s.kc('pod-bad-repo', 'get pod t2');
  s.kc('pod-bad-repo', 'describe pod t2');
  s.k('delete pod t2 --grace-period=0 --force');

  // node failure
  s.k('create deployment spread --image=nginx:1.27 --replicas=6');
  s.rolloutStatus('spread');
  s.kc('node-failure', 'get pods -o wide');
  s.docker('stop', 'kubegame-worker2');
  s.until(
    (st) =>
      getObject(st, 'Node', 'kubegame-worker2')?.status.conditions?.find((c) => c.type === 'Ready')
        ?.status !== 'True',
    300,
  );
  s.sleep(5);
  s.kc('node-failure', 'get nodes');
  s.kc('node-failure', 'get pods -o wide');
  s.kc('node-failure', 'describe node kubegame-worker2');
  s.sleep(320);
  s.kc('node-failure', 'get pods -o wide');
  s.kc('node-failure', 'get deployment spread');
  s.kc('node-failure', 'get events --field-selector involvedObject.kind=Node');
  s.docker('start', 'kubegame-worker2');
  s.sleep(60);
  s.k('delete deployment spread');
  s.sleep(40);

  // relabelling a Deployment's Pod (captured by hand for lesson 7)
  s.kc('relabel', 'create deployment web --image=nginx:1.27 --replicas=3');
  s.rolloutStatus('web');
  s.kc('relabel', 'get pods --show-labels');
  const picked = listObjects(s.state, 'Pod')
    .filter((p) => p.metadata.labels?.app === 'web')
    .map((p) => p.metadata.name)
    .sort()[0]!;
  s.kc('relabel', `label pod ${picked} app=debug --overwrite`);
  s.sleep(3);
  s.kc('relabel', 'get pods --show-labels');
  s.kc('relabel', `get pod ${picked} -o jsonpath='{.metadata.ownerReferences}'`);
  s.kc('relabel', 'get pods -l app=web');
  s.kc('relabel', `label pod ${picked} app=web --overwrite`);
  s.sleep(3);
  s.kc('relabel', 'get pods --show-labels');
  s.kc('relabel', 'get pods -l pod-template-hash');
  s.kc('relabel', "get pods -l '!tier'");
}

/** Minimal LCS line diff for the GOLDEN_REPORT debugging output ("-" real, "+" simulator). */
function lineDiff(a: string, b: string): string {
  const x = a.split('\n');
  const y = b.split('\n');
  const dp = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      dp[i]![j] = x[i] === y[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      out.push(`  ${x[i]}`);
      i++;
      j++;
    } else if (j < y.length && (i >= x.length || dp[i]![j + 1]! >= dp[i + 1]![j]!)) out.push(`+ ${y[j++]}`);
    else out.push(`- ${x[i++]}`);
  }
  return out.join('\n');
}

/** Drop the lines before the first one matching `from` (real output only; see KnownDifference.expectedFrom). */
function cutBefore(text: string, from: RegExp | undefined): string {
  if (!from) return text;
  const lines = text.split('\n');
  const i = lines.findIndex((l) => from.test(l));
  return i < 0 ? text : lines.slice(i).join('\n');
}

const story = new Story();
const SCENARIOS = [
  ...new Set(
    Object.keys(import.meta.glob('/fixtures/real/k8s/*.txt')).map((p) =>
      p.replace('/fixtures/real/k8s/', '').replace('.txt', ''),
    ),
  ),
].sort();

beforeAll(() => {
  playStory(story);
});

describe('kubectl golden tests (fixtures/real/k8s)', () => {
  it.each(SCENARIOS)('%s', (scenario) => {
    const ran = story.ran.get(scenario);
    expect(ran, `story never ran scenario ${scenario}`).toBeDefined();
    const known = KNOWN_DIFFERENCES[scenario] ?? {};
    ran!.forEach((r, i) => {
      const label = `${scenario} #${i}: kubectl ${r.command}`;
      const diff = known.all ?? known[`#${i}`] ?? known[r.command];
      if (diff && !diff.ignore && !diff.expectedFrom) return;
      const opts = {
        keepNodeNames: NODE_SCENARIOS.has(scenario),
        ...(diff?.ignore ? { ignore: diff.ignore } : {}),
      };
      const actual = normalizeK8s(r.output, opts);
      const expected = normalizeK8s(cutBefore(r.expected.output, diff?.expectedFrom), opts);
      if (actual !== expected || r.exitCode !== r.expected.exitCode) {
        console.log(
          `### ${label} [exit ${r.exitCode} vs ${r.expected.exitCode}]\n${lineDiff(expected, actual)}`,
        );
      }
      expect.soft(r.exitCode, `${label} (exit code)`).toBe(r.expected.exitCode);
      expect.soft(actual, label).toBe(expected);
    });
  });
});

/** STATUS and restart count of the single row of a `kubectl get pod` table. */
function podRow(output: string): { status: string; restarts: number } {
  const cols = (output.split('\n')[1] ?? '').trim().split(/\s+/);
  return { status: cols[2] ?? '', restarts: Number(cols[3] ?? Number.NaN) };
}

describe('crashloop timeline (tolerance)', () => {
  it('restarts and statuses track the real kubelet back-off', () => {
    const samples = (story.ran.get('crashloop-timeline') ?? []).filter(
      (r) => r.command === 'get pod crashloop',
    );
    expect(samples.length).toBeGreaterThan(50);
    const allowed = new Set(['Pending', 'ContainerCreating', 'Running', 'Error', 'CrashLoopBackOff']);
    const statuses = new Set<string>();
    samples.forEach((r, i) => {
      const sim = podRow(r.output);
      const real = podRow(r.expected.output);
      statuses.add(sim.status);
      expect.soft(allowed.has(sim.status), `sample #${i} status ${sim.status}`).toBe(true);
      expect
        .soft(
          Math.abs(sim.restarts - real.restarts),
          `sample #${i} restarts ${sim.restarts} vs ${real.restarts}`,
        )
        .toBeLessThanOrEqual(1);
    });
    expect(statuses.has('CrashLoopBackOff')).toBe(true);
    expect(statuses.has('Error')).toBe(true);
    const last = samples.at(-1)!;
    expect(
      Math.abs(podRow(last.output).restarts - podRow(last.expected.output).restarts),
    ).toBeLessThanOrEqual(1);
  });
});
