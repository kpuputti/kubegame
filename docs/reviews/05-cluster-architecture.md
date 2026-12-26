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

## Round 2 (2026-12-26)

Real-world check for quiz `back`: on kind, a node was powered off until its
Pods were evicted and replaced, then powered on again. Its Terminating Pods
were gone within 15 s, the node was Ready, and nothing moved back in the
next minute (`fixtures/real/notes/node-return.txt`).

### Technical reviewer: 0 critical, 0 major, 8 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | minor | "Four parts" vs the parts listed. | Reworded to match the list. |
| 2 | minor | `get pods -n kube-system` listing presented as complete. | "Some of the lines from…", with all three kube-proxy Pods. |
| 3 | minor | `LastHeartbeatTime` wording. | "sent when something changes or at least every 5 minutes". |
| 4 | minor | Missing Simplified callouts (one request per command in the layer; controller timing). | New callout after the 4-step list; SIMPLIFICATIONS "Controller timing" callout column set to No (the lesson says "a split second"). |
| 5 | minor | "Apps keep serving" while the API server is down needs a caveat. | "apps that don't need the Kubernetes API keep serving"; `api-down` explanation adds the exception. |
| 6 | minor | EndpointSlice caption. | "finds the Pods that match the Service's selector and records which of them are ready." |
| 7 | minor | Pull time in events vs SIMPLIFICATIONS. | Not a real inconsistency (LAST SEEN floors seconds); the SIMPLIFICATIONS "Pull time" row now states the real rule. |
| 8 | minor | Hint 2 doesn't say when the button unlocks. | "Once a new Pod is running on another node, the "Plug node-3 back in" button unlocks…" |

### Learner reviewer: 0 critical, 2 major, 8 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | HTTP jargon in the layer captions. | HTTPS/GET/POST glossed before the layer; captions say "in the background" and "its replicas count". |
| 2 | major | Failure step is dense: "three" vs four bullets, "condition" undefined. | Count fixed; condition defined in place. |
| 3 | minor | kube-system excerpt. | See technical 2. |
| 4 | minor | "kind" (the tool) clashes with `kind:` in YAML. | Note added where kind first appears. |
| 5 | minor | Plain `get events` doesn't tick the trail goal. | Brief: "(filtered by its name, as in the lesson)". |
| 6 | minor | 'moved' goal vs a Pod still Terminating on node-3. | Label adds "(the old one may still show Terminating)". |
| 7 | minor | Services used before they are explained. | One-line gloss. |
| 8 | minor | Story continuity (Kit's line, Pebble "alone", lesson 6's lesson-4 reference). | Kit: "My practice cluster is Sproutwise's cluster now…"; Pebble "still serving Sproutwise alone"; lesson 6: "lesson 8 shows how its ReplicaSet does it". |
| 9 | minor | Quiz `back` option wording. | "They stay on node-1 and node-2; nothing moves back to node-3" (checked on kind, above). |
| 10 | minor | Simulated faults keep containers unreachable but the sim doesn't say so. | SIMPLIFICATIONS "Node power loss" row. |

Majors were found, so round 3 runs.

## Round 3 (2026-12-26)

Fresh reviewers, same inputs and checklist as round 2.

### Technical reviewer: 0 critical, 1 major, 8 minor

| Sev | Finding | Resolution |
| --- | --- | --- |
| major | The "Kubelet" layer caption said SIGTERM-then-kill as if the kubelet signals processes itself, and the garbage-collector caption suggested kubectl waits for dependents. | Captions: "It asks the containers to stop, and forces them after the grace period (30 seconds by default)"; the garbage collector "deletes the objects the Deployment owned through the API server (kubectl returns without waiting for this)". |
| minor | Eviction reasoning didn't name the controller that does it. | Reasoning log prefix `taint-eviction-controller:`. |
| minor | `describe node` Conditions columns drifted from kind by one space. | Fixed, with a column test against `fixtures/real/k8s/describe-node.txt`. |
| minor | The automatic 5-minute NoExecute toleration wasn't explained. | Taints bullet explains it and where it shows (Tolerations in `describe pod`). |
| minor | Control plane term missed the cloud controller manager. | Added. |
| minor | `api-down` explanation needed the cluster DNS caveat. | Added. |
| minor | "Nothing moves back" not said in the failure step. | "When `node-3` comes back, nothing moves back to it: Kubernetes never moves a running Pod." |
| minor | Pull-time rounding in SIMPLIFICATIONS imprecise. | "Pull time" row restated. |
| minor | `kube-system` listing in the sim vs the static block. | Callout that the simulator prints a note instead of a list. |

### Learner reviewer: 0 critical, 4 major, 13 minor

| Sev | Finding | Resolution |
| --- | --- | --- |
| major | The control plane layer auto-advances faster than a caption can be read. | The layer starts paused on step 1; "Next step →" / "← Previous step" move by hand, "Play steps" gives each step `max(4 s, 250 ms per word + 1.5 s)`. Unit test `ControlPlaneLayer.test.tsx`; e2e checks it stays on step 1 until "Next step →". |
| major | Step 1 mixes Sproutwise's nodes with kind's control-plane node and the kube-system list. | Step 1 shows only Sproutwise; the kind blocks moved to a new "A real control plane" section at the end of step 2. |
| major | Captions use jargon (SIGTERM, EndpointSlice). | Plain-language captions ("its lists of Pod addresses"). |
| major | The trail goal and hints didn't say how to find who scheduled and started the Pod. | Goal label names `kubectl describe pod` or name-filtered `get events`; hints point at the From column and the missing Pulling event when the image is present. |
| minor | Several wording, gloss and continuity fixes (the `default/` namespace prefix in events, "test run of sprout-api", "Press Play above the diagram…", node controller gloss, brief mentions the Reasoning log and the speed control, longer `api-down` wrong options). | Fixed. |
| minor | Tab completion isn't available for long Pod names. | Not fixed: the hint says to copy the name from the list. |
| minor | Quiz option lengths give the answer away. | Partly fixed (`api-down` options evened out). |
| minor | No question on the order of the chain. | Not fixed: the quiz is at its 5-question limit and the layer itself drills the order. |

Round 3 is the last round (at most 3). Its majors are fixed and checked by
tests and the e2e spec instead of a fourth review; recorded in DECISIONS.
