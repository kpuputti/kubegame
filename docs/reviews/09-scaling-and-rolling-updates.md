# Review log: lesson 9, Scaling and rolling updates

Reviewers get the lesson files, the rendered snapshot
(`src/content/lessons/__rendered__/09-scaling-and-rolling-updates.txt`),
DESIGN, SIMPLIFICATIONS and STORY (plus lessons 1–8 for the learner) and the
checklist, never the author's conclusions.

Real-world check: every output comes from the golden-tested simulator.
`kubectl scale` up and down → `fixtures/real/k8s/scale.txt`; `set image`,
`rollout status` (progress lines, `--timeout` error), `get rs` after a
rollout, a stuck rollout on an image that can't be pulled, `rollout
history`, `undo` (revision renumbering), `--to-revision` and the
`kubernetes.io/change-cause` annotation → `rollout.txt`. The surge and
unavailable arithmetic follows the Deployment controller's own rounding,
which the deployment golden scenarios cover.

## Round 1 (2026-12-26)

### Technical reviewer: 1 critical, 2 major, 7 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | critical | `stuck` explanation for "only one new Pod": Recreate would start three new Pods, and "keeps all old Pods" is only true with 3 replicas. | Rewritten: Recreate deletes the old Pods first but then starts three; with 3 replicas maxUnavailable rounds down to 0. |
| 2 | major | Caption and table count 4 Pods while the output lists Terminating ones too: terminating Pods don't count toward the limits. | Sentence under the table; caption says "not counting the Terminating one"; `surge-math` prompt says the same. |
| 3 | major | `stuck` "replaced" explanation states the 3-replica case as a general rule. | "With 3 replicas, maxUnavailable is 0, so…". |
| 4 | minor | Apply does use the last-applied annotation. | "Apply sets every field in the file to the file's value wherever the cluster differs." Lesson text matches. |
| 5 | minor | `rollout status` without `--timeout` exits at the progress deadline. | Said so in step 4 and hint 1. |
| 6 | minor | Default block showed `replicas: 3` as a default. | Block shows only `strategy`. |
| 7 | minor | `--to-revision=2` points at the broken release. | "`--to-revision` with a number from the history". |
| 8 | minor | Change-cause note is copied to later revisions and needs `--overwrite` to change. | The annotate example is gone; CHANGE-CAUSE is one sentence (learner 9). |
| 9 | minor | Scale-down order skips the "crowded node" rule. | "prefers Pods on nodes that have more of them, then the newest". |
| 10 | minor | Only literal zeros are refused by the API. | "both to work out to 0… Kubernetes doesn't allow it". |

### Learner reviewer: 0 critical, 4 major, 13 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | The undo goal checks a typed command; applying the 1.1 file first then undoing brings v2.0 back. | Goal judged by revision history (the 1.1 template came back after v2.0), so applying the file counts; brief says why to roll back first; hint 2 says undo goes one revision back. Tests for both paths. |
| 2 | major | "Available" never defined. | Defined with "ready" (and `minReadySeconds`), and AVAILABLE explained in step 4. |
| 3 | major | Transcript 4 caption vs four rows. | See technical 2. |
| 4 | major | Kit's win line is vague; the file is left out of step. | "Now sprout-api.yaml still says 3 replicas and 1.1: update it before anyone applies it." |
| 5 | minor | "Rollout" undefined. | Defined with rolling update. |
| 6 | minor | `deployment/sprout-api` vs `deployment sprout-api`. | One sentence. |
| 7 | minor | "Pending termination" and the unseen Terminating Pods. | Explained; transcript 3 ends with `kubectl get pods`. |
| 8 | minor | `--to-revision=2` example. | See technical 7. |
| 9 | minor | Step 4 too dense; change-cause a tangent. | Shortened to one sentence; revision number tied to lesson 8's annotation. |
| 10 | minor | `rollout status` without `--timeout` on a stuck rollout. | See technical 5. |
| 11 | minor | Brief doesn't say why to roll back first. | "Kit wants a known-good state first". |
| 12 | minor | Transcript 4 drops `type`. | "(`type` defaults to RollingUpdate, so it's left out)". |
| 13 | minor | "Both can't be 0". | "They can't both be 0". |
| 14 | minor | Apply explanation. | See technical 4. |
| 15 | minor | "Spare room in the cluster". | "the nodes to have room for extra Pods for a while". |
| 16 | minor | Readiness explained after it's needed. | Moved before the numbered list. |
| 17 | minor | Stop-signal back-reference. | "ignores the request to stop (lessons 3 and 4)". |

A critical and majors were found, so round 2 runs.

## Round 2 (2026-12-26)

### Technical reviewer: 0 critical, 0 major, 6 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | minor | The 10 minutes count from the last progress, not from running the command. | Hint 1: "waits until the progress deadline, 10 minutes without progress". |
| 2 | minor | "A stuck rollout stays stuck": Kubernetes keeps retrying. | "stays stuck until its cause goes away. Kubernetes keeps retrying … but it never rolls back by itself." |
| 3 | minor | With `maxSurge: 0` the replacement Pod is a second younger than the old Pod's deletion; real controllers do both within milliseconds. | Sim fix: `settleControllers` runs the workload chain twice, so the new ReplicaSet's Pod is created in the same settle. Regression test in `workloads.test.ts`. |
| 4 | minor | Hint 2: "undo always goes one revision back" vs `--to-revision`. | "Plain undo goes one revision back: if you shipped 2.0 first, undo would bring back the broken v2.0, so undo first." |
| 5 | minor | "Scales it back up (here it still had all 3 Pods)" contradicts itself. | "that ReplicaSet becomes the current one again. Usually the Deployment then scales it back up. Here it never lost its 3 Pods…" |
| 6 | minor | `four-four`: the API refuses both set to 0, not values that round to 0. | "would need maxSurge and maxUnavailable both set to 0, which the API server refuses". |

### Learner reviewer: 0 critical, 1 major, 11 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | "1 old replicas are pending termination" next to three `Terminating` Pods looks contradictory. | Explained: it counts old Pods not yet removed; Terminating Pods are no longer counted. |
| 2 | minor | "Scales it back up" contradiction. | See technical 5. |
| 3 | minor | Rounding steps not shown. | Table has a "25% of replicas" column. |
| 4 | minor | The puzzle uses 5 replicas; the table jumps from 4 to 10. | Row for 5 (1.25 → 2 and 1: at most 7, at least 4). |
| 5 | minor | The status goal passes on the instant `rollout status` after undo. | Goal counts only a `rollout status` after the last change to sprout-api; label says so; test. |
| 6 | minor | Hint 2 hides the undo trap. | See technical 4. |
| 7 | minor | Old ReplicaSets aren't kept forever. | "keeps the 10 most recent old ReplicaSets unless you set `revisionHistoryLimit`". |
| 8 | minor | "Both answering requests… cope with that" is vague, and Services come in lesson 10. | "requests are spread across all of them (lesson 10 shows how)", with a concrete example. |
| 9 | minor | Scale-down "more of them" is ambiguous. | "nodes running more of its Pods (which keeps the rest spread out)". |
| 10 | minor | Where `minReadySeconds` lives. | "a field in the Deployment's `spec`". |
| 11 | minor | `containers[].name` notation. | "the `name:` under `containers:` in the Pod template". |
| 12 | minor | Pebble watching people; STORY beat says "a release with a bug". | Pebble: `office playlist: paused by rosa. reason: "SIGNUPS!!!"`; STORY.md beat 9 says "a typo in its image tag". |

A major was found, so round 3 runs.
