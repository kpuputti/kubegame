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
