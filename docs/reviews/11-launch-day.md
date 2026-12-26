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
`curl` failure texts follow curl 8.10+ (see the docker fixtures).
