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
