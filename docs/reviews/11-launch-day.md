# Review log: lesson 11, Launch day

Reviewers get the lesson files, the rendered snapshot
(`src/content/lessons/__rendered__/11-launch-day.txt`), DESIGN,
SIMPLIFICATIONS and STORY (plus lessons 1–10 for the learner) and the
checklist, never the author's conclusions.

Real-world check: every output comes from the golden-tested simulator.
A powered-off node: `get nodes` NotReady, the Deployment's READY dropping
while `get pods` keeps showing the node's Pod as `1/1 Running` →
`fixtures/real/k8s/node-failure.txt`; Pods left `Terminating` on a node that
is down → the same fixture and `notes/node-return-events.txt`; a stuck
rollout on a tag that doesn't exist (`ImagePullBackOff`, the old ReplicaSet
kept) → `describe-deployment-stuck.txt` and `pod-image-change.txt`;
`rollout undo` → `rollout.txt`; `describe service` with an empty Endpoints
line → `service-no-endpoints.txt`; a connection to a Service with no
endpoints is refused → `service-no-endpoints-connect.txt`; a list with no
match (`No resources found in default namespace.`) → `empty.txt`.
`curl` failure texts follow curl 8.10+ (see the docker fixtures). Checked on
a 2-node kind cluster for round 1 (`fixtures/real/notes/launch-day-checks.txt`):
`curl` to a NodePort with no endpoints, and to a stopped node, both fail at
once with exit 7 "Could not connect to server"; about 60 s after a power cut
the Deployment shows 0/2 while both Pods still show `1/1 Running`.

## Round 1 (2026-12-26)

Technical reviewer: 0 critical, 0 major, 9 minor. Learner reviewer: 0
critical, 2 major, 13 minor.

### Technical

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Minor | node-down explanation says Pod status comes only from the kubelet; the control plane marks it not ready. | Explanation and step text: READY/STATUS show the kubelet's last report; the control plane marks the Pod not ready, hence 2/3. |
| 2 | Minor | "Nothing remembers that": the undo is in rollout history. | "The undo is in `kubectl rollout history`, but apply doesn't look at it." |
| 3 | Minor | "never checks whether an image exists" is too absolute (admission webhooks). | "Kubernetes doesn't check by default …". |
| 4 | Minor | "check the endpoints before anything else" contradicts the triage order. | "When requests fail but the Pods run, check the Service's endpoints early." |
| 5 | Minor | `kubectl rollout history` and `kubectl logs --previous` in the table are incomplete. | `rollout history deployment/NAME`, `logs NAME --previous` (also `describe … NAME`). |
| 6 | Minor | Only controller-managed Pods are replaced after a node fails. | "A Deployment's Pods there are replaced on other nodes …". |
| 7 | Minor | Hint 1 says "outside in", the lesson says machines up. | "Start with the machines and work up". |
| 8 | Minor | Source titled "Debugging Kubernetes nodes" is "Troubleshooting Clusters"; nothing backs `logs --previous`. | Renamed; added Debug Running Pods. |
| 9 | Minor | NodePort-with-no-endpoints from outside and READY dropping at ~60 s lack fixtures. | Both captured on kind (see above); they match. |

### Learner

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Major | `curl` to node-3's address answered while node-3 had no power, and ticked the curl goal. | Sim: a powered-off node's address refuses (as captured on kind), and a Pod on a powered-off node doesn't answer. Regression test in `11-launch-day/puzzle.test.ts`; SIMPLIFICATIONS row added. |
| 2 | Major | Terminating and ContainerCreating Pods on node-3 at the start aren't explained. | New paragraph in step 1: every Pod on a dead node keeps its last reported state; a Pod being removed stays Terminating until the node returns. |
| 3 | Minor | Caption says "refused", output says "Could not connect". | "curl can't connect: …". |
| 4 | Minor | Theo's line has three sentences. | Merged into two. |
| 5 | Minor | "Triage" defined but never used. | Used as a term in step 1. |
| 6 | Minor | Hint 1 "outside in". | Same fix as technical #7. |
| 7 | Minor | "before anything else" contradicts step 1. | Same fix as technical #4. |
| 8 | Minor | `-l` also lists Pods that aren't ready. | "lists the Pods the selector matches, and the ready ones among them are the Service's endpoints". |
| 9 | Minor | "never checks" too absolute. | Same fix as technical #3. |
| 10 | Minor | Table overstates which Pods are replaced. | Same fix as technical #6. |
| 11 | Minor | The curl goal can tick before "it all works". | Brief now says "Check with `curl` that the link loads the plant list". |
| 12 | Minor | "layer" has a new, undefined meaning. | Kit says "one part at a time" (story and win). |
| 13 | Minor | The brief doesn't say node-3 can be plugged back in. | "If a machine has lost power, the button below plugs it back in." |
| 14 | Minor | The link depends on one node. | Kit's win line: "Next, a load balancer in front, so the link doesn't depend on one machine." |
| 15 | Minor | No line marks the end of the course. | Kit's win line looks back: "from one laptop to a cluster that got through launch day". |

Two majors, so round 2 runs.

## Round 2 (2026-12-26)

Technical: 0 critical, 1 major, 7 minor. Learner: 0 critical, 1 major, 8 minor.

### Technical

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Major | "stays Terminating until the node comes back" reads as the only way out; deleting the Node or force-deleting the Pod also clear it. | "…until the node comes back and its kubelet confirms the containers stopped, or until someone removes the node from the cluster or force-deletes the Pod (lesson 4)". Force-delete page added to sources. |
| 2 | Minor | The evicted Pod stays listed as Terminating next to its replacement. | Said in the `look` step and in the quiz `gone` explanation. |
| 3 | Minor | The 5 minutes count from NotReady, not from the power cut. | "About 5 minutes after the node turned NotReady" in the step, the fix table and quiz explanations. |
| 4 | Minor | "a job for a person" is too absolute for clouds. | "Kubernetes doesn't repair machines: getting node-2 back is up to a person (or, in a cloud, the provider's node repair)." |
| 5 | Minor | After plugging a node back in, RESTARTS stays 0 here; a real kubelet restarts the containers. | Simplified callout in the `look` step; SIMPLIFICATIONS row's callout column updated. |
| 6 | Minor | Hint 1 says the Endpoints line lists Pods. | "list any Pod addresses?" |
| 7 | Minor | Theo's line has three sentences; Pebble reads as speech. | Theo's line has two sentences (no change). Pebble's lines are now status lines: "uptime 41 days. neighbour: no signal" / "neighbour: back online". |
| 8 | Minor | The start state's `ContainerCreating` Pod on node-3 might be `Pending` on a real cluster. | Kept: in the story the kubelet had started the Pod (and posted ContainerCreating) before the power went, which a real node does within a second of binding. The lesson's claim ("Running, ContainerCreating, anything") holds either way. |

### Learner

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Major | The lesson implies the stuck release helped take the site down; only the selector did. | New paragraph in the `follow` step (a stuck rollout keeps the old Pods serving, lesson 9; follow the request to find the outage). Hint 2 names the selector as the outage; hint 3 and the solution fix the Service and run `curl` first. |
| 2 | Minor | Which node's address is Rosa's link? | Brief: "Rosa's laptop opens `http://172.18.0.2:30080` (node-1's address on the office network)". |
| 3 | Minor | Radio vs flyers, and a private address read out to the public. | Story: the presenter visits the office and opens the site on Rosa's laptop. Flyers dropped. Kit: "a load balancer in front, so anyone can reach the site". |
| 4 | Minor | The `api` goal waits for eviction if node-3 stays down. | Hint 2: "sprout-api can't reach 5 ready Pods while one of its Pods is stuck there." |
| 5 | Minor | Lesson 6 taught `Unknown` for unreachable nodes. | "It doesn't turn `Unknown` (lesson 6) on its own either." (matches `fixtures/real/k8s/node-failure.txt`). |
| 6 | Minor | "marks the Pod not ready" can't be seen. | "(`kubectl describe pod NAME` shows `Ready False` under Conditions)"; the sim sets that condition. |
| 7 | Minor | "leave `sprout-api.yaml`" is ambiguous. | "fix `sprout-api.yaml` so that applying it again won't bring the broken release back". |
| 8 | Minor | AGE columns are short for "this morning". | Kept: the sim starts the cluster a few minutes before the puzzle, like every lesson. |
| 9 | Minor | The `curl` goal can tick early. | Kept on purpose; hint 3 now runs `curl` right after the Service fix. |

Two majors, so round 3 runs.

## Round 3 (2026-12-26)

Technical: 0 critical, 0 major, 7 minor. Learner: 0 critical, 0 major, 11 minor.

### Technical

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Minor | Hint 2's "can't reach 5 ready Pods" stops being true once node-3's Pods are evicted. | "…until it's back, or until its Pods there are replaced about 5 minutes after it turned NotReady." |
| 2 | Minor | "(lesson 4)" sits on force-delete, which no lesson teaches; clouds remove nodes automatically. | "removing the node from the cluster (lesson 4; in a cloud this can happen automatically) or force-deleting the Pod, which drops its record without waiting for the node (beyond this course)". |
| 3 | Minor | The force-delete page mentions `Unknown`, the lesson says it doesn't show. | "in current Kubernetes these Pods keep showing their last status"; ground truth is `fixtures/real/k8s/node-failure.txt` (Terminating, never Unknown, on v1.37 nodes). |
| 4 | Minor | "Every Pod on a dead node keeps the last state" ignores eviction. | "Until it is evicted, every Pod…". |
| 5 | Minor | A Pod's IP can change after a power cut; the sim keeps it. | Noted in the SIMPLIFICATIONS "Node power loss" row (no callout: the puzzle never compares IPs). |
| 6 | Minor | No doc source for "Kubernetes doesn't check whether an image exists" and "marks the Pod not ready". | Images page added to sources; the not-ready claim is backed by `node-failure.txt` and `launch-day-checks.txt`, plus the Pod conditions page. |
| 7 | Minor | Kit's "Next, a load balancer" teases a lesson that doesn't exist. | "A real launch would put a load balancer in front, …". |

### Learner

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Minor | `rollout status` or waiting lets eviction change the puzzle and contradicts hint 2. | Same fix as technical #1. Goals already accept the evicted path (any valid path wins). |
| 2 | Minor | `3/5 3 3` is easy to misread. | Triage item 2: "UP-TO-DATE counts Pods on the new template, ready or not, and the AVAILABLE ones can all be old Pods". |
| 3 | Minor | Force-delete cites the wrong lesson. | Same fix as technical #2. |
| 4 | Minor | Pod Conditions not taught. | "a list of yes/no facts about the Pod, like a node's in lesson 5". |
| 5 | Minor | "doesn't turn `Unknown` on its own" is vague. | Same fix as technical #3, naming lesson 6's claim. |
| 6 | Minor | Why an old Pod is Terminating at the start. | Hint 2: "the rollout had just started removing one old Pod (with 5 replicas, maxUnavailable is 1)". |
| 7 | Minor | The lesson doesn't separate a wrong `targetPort` from a wrong selector. | Sentence in the `follow` step. |
| 8 | Minor | The quiz doesn't test "which problem is the outage". | New choice question `outage` (5 questions now). `fix-selector` keeps the label in its prompt: a fix question has no terminal to look it up. |
| 9 | Minor | Nobody says it's launch day before Kit. | Rosa: "We launch today, and a radio presenter is visiting at noon!" |
| 10 | Minor | Kit's last line suggests a lesson 12. | Same fix as technical #7. |
| 11 | Minor | `get nodes` and `get pods -l` aren't new commands. | Kept: the cheat sheet groups commands by lesson, and these two are the finale's triage pair. |

No critical or major findings, and three rounds are done: lesson 11 is finished.
