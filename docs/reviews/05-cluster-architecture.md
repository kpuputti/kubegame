# Review log: lesson 5, Cluster architecture

Reviewers get the lesson files, the rendered snapshot
(`src/content/lessons/__rendered__/05-cluster-architecture.txt`), the control
plane layer captions (`src/ui/controlplane/flow.ts`), DESIGN,
SIMPLIFICATIONS and STORY (plus lessons 1–4 and lesson 6's opening for the
learner) and the checklist, never the author's conclusions.

Real-world check: `kubectl get nodes` (with and without `-o wide`),
`describe node`, `get events` and the node-failure timeline come from the
golden-tested simulator (`fixtures/real/k8s/get-nodes.txt`,
`describe-node.txt`, `get-events.txt`, `node-failure.txt`). The two static
blocks (`get nodes` and `get pods -n kube-system` on kind) are copied from
`fixtures/real/k8s/get-nodes.txt` and `kube-system.txt`.

## Round 1 (2026-12-26)

### Technical reviewer: 0 critical, 3 major, 8 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | "The parts never call each other directly" is false (API server → kubelet for logs, kubelet → runtime, API server → etcd). | "The controllers, the scheduler and the kubelets never talk to each other…" plus "(The API server does call a kubelet directly for a few things, such as fetching a container's logs.)" Theo's win line no longer says the API server is the only one anybody talks to. |
| 2 | major | Control plane layer: Pod-delete caption makes the replacement wait for the kubelet. | `flow.ts`: the ReplicaSet step now comes first ("sees it marked for deletion, stops counting it, and creates a replacement at once"); regression test in `flow.test.ts`. |
| 3 | major | Cheat sheet: `get events` "newest last" is false. | Dropped. |
| 4 | minor | kube-proxy in a list called the control plane's programs. | "The four control plane programs, plus `kube-proxy`, which runs on every node". |
| 5 | minor | 'elect' explanation: "more than one" control-plane machine. | "several (usually three)"; failure step "usually at least three". |
| 6 | minor | Conditions called the kubelet's last report; `LastHeartbeatTime` minutes before the power cut; the sim never refreshed it. | Bullet reworded (node controller set `Unknown`); new Lease bullet (`RenewTime` is the heartbeat); sim now posts node status every 5 minutes (`nodeLifecycle.ts`, test in `workloads.test.ts`), so `LastHeartbeatTime` is 09:00:01. |
| 7 | minor | Delete reply caption order (kubectl prints, then waits). | Caption: "kubectl prints that it was deleted, then (by default) waits until the object is really gone." |
| 8 | minor | v1.37 vs v1.38. | "(it ran Kubernetes v1.37, hence the version)". |
| 9 | minor | SIMPLIFICATIONS promises a scheduler-scoring sentence. | Callout column set to "No": the scoring difference doesn't show in any lesson's placements. |
| 10 | minor | Namespaces and the OCI standard unsourced. | Namespaces page and OCI image spec added. |
| 11 | minor | Plugging in early strands the puzzle. | See learner 1. |

### Learner reviewer: 0 critical, 5 major, 15 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | Plugging node-3 in before the replacement leaves the puzzle unwinnable; only the answer hint says so. | New shared behaviour: a puzzle action can be `availableWhen` with a `waitLabel`. The button stays disabled ("Available once the control plane has replaced node-3's Pod") until the replacement is running. The reference solution runner fails if it presses a disabled button. Tests: `PuzzleActions.test.tsx`, `scenario.test.ts`, lesson 5 `puzzle.test.ts`. |
| 2 | major | Replacement happens before the learner looks. | Opens 270 s after the power cut: about 80 s until the replacement (test pins it between 60 and 120 s). |
| 3 | major | Puzzle repeats lesson 4; doesn't use lesson 5's ideas. | New goal: read the replacement Pod's events (`get events --field-selector involvedObject.name=…` or `describe pod`) to see the scheduler and kubelet at work. Brief and hints updated. |
| 4 | major | kube-proxy among control plane programs. | See technical 4. |
| 5 | major | Conditions bullet names the wrong component. | See technical 6. |
| 6 | minor | Heartbeat vs LastHeartbeatTime. | See technical 6. |
| 7 | minor | NotReady vs Unknown. | "sets the node's `Ready` condition to `Unknown`, which `kubectl get nodes` shows as `NotReady`". |
| 8 | minor | Two taints called halves. | "two with the key `node.kubernetes.io/unreachable`: the `NoSchedule` one… the `NoExecute` one…". |
| 9 | minor | "Four parts" can't be counted; no subject for the eviction. | "a controller in the controller manager marks the Pod… Each part does one job". |
| 10 | minor | "never call each other" vs etcd. | See technical 1. |
| 11 | minor | Event sources not visible in `get events`. | Note that `kubectl describe` shows a `From` column, as in the failure step. |
| 12 | minor | "real cluster" / "a cluster like this one". | "On many clusters"; "On the kind cluster". |
| 13 | minor | Layer caption jargon (authentication, authorization, admission). | One-sentence gloss before the ClusterView. |
| 14 | minor | Container runtime vs language runtime. | "(Not the same as a language runtime like lesson 1's Node.js.)" |
| 15 | minor | "evicts", "key-value store", "namespace" undefined. | Glossed in place. |
| 16 | minor | Story: three sprout-api Pods already run before "sprout-api moves in". | Kit: "a fire drill with a test copy of sprout-api"; win: "Tomorrow the real sprout-api moves in." |
| 17 | minor | `api-down` option vs explanation ("nothing can be started" vs restarts). | "nothing new can be created, changed or replaced". |
| 18 | minor | Rosa's voice; five vs six minutes. | "And I want to see it survive a broken machine. Then I can tell everyone!"; win: "six-minute wobble… I'm telling everyone!" |
| 19 | minor | Version mismatch. | See technical 8. |
| 20 | minor | (Also found while fixing) The control plane layer's "Next →" and "← Back" clashed with the lesson's Next button for keyboard and screen-reader users. | Renamed "Next step →" and "← Previous step"; e2e lookups use exact names. |

Majors were found, so round 2 runs.
