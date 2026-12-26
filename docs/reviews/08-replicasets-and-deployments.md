# Review log: lesson 8, ReplicaSets and Deployments

Reviewers get the lesson files, the rendered snapshot
(`src/content/lessons/__rendered__/08-replicasets-and-deployments.txt`),
DESIGN, SIMPLIFICATIONS and STORY (plus lessons 1–7 for the learner) and the
checklist, never the author's conclusions.

Real-world check: every output in the lesson comes from the golden-tested
simulator. `describe rs` → `fixtures/real/k8s/describe-replicaset.txt`;
`get pod -o yaml` owner references → `get-pod-yaml.txt`; `get rs` →
`get-replicasets.txt`; deleting a Deployment → `delete-cascade.txt`; a
replacement Pod → `self-healing.txt`; the selector/template mismatch →
`errors.txt`. A bare Pod not adopted by a Deployment's ReplicaSet, and a
hand-scaled ReplicaSet reset by its Deployment, were run on kind:
`fixtures/real/notes/labels-and-owners.txt`.

## Round 1 (2026-12-26)

### Technical reviewer: 0 critical, 3 major, 10 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | `adopt` wrong-option explanation says the Deployment's selector doesn't match web-1 (it does; the ReplicaSet's adds `pod-template-hash`). | "the Deployment's ReplicaSet also selects on `pod-template-hash`, which web-1 doesn't have". |
| 2 | major | "The kubelet… never creates Pods" is false (static Pods). | "doesn't make replacement Pods for a ReplicaSet". |
| 3 | major | "Moves the Pods over to a new ReplicaSet": no Pod moves. | Lesson, quiz option and explanation now say the new ReplicaSet creates new Pods while the old one deletes its own. |
| 4 | minor | "The Deployment controller sets it back" overgeneralises beyond replicas. | "If you scale a Deployment's ReplicaSet by hand, the Deployment controller scales it back" (the case checked on kind). |
| 5 | minor | A ReplicaSet counts the Pods it owns, not every matching Pod. | Term and step text: "the Pods it owns that match its selector". |
| 6 | minor | Garbage-collection wording: the GC deletes the Pods, and only by default. | Term, command description and `delete-deployment` explanation reworded. |
| 7 | minor | Hint 2: "The Deployment won't adopt" (only ReplicaSets adopt). | "The Deployment's ReplicaSet won't adopt". |
| 8 | minor | "The ReplicaSet names each Pod itself" (the API server adds the suffix). | "each Pod gets a generated name". |
| 9 | minor | "five random characters, such as `-7wcn8`". | "a dash and five random characters, such as `7wcn8`". |
| 10 | minor | "Moving hand-made Pods under a Deployment"; docs advise against leftover Pods matching a selector. | "Replacing hand-made Pods with a Deployment"; one sentence on not leaving matching hand-made Pods. |
| 11 | minor | `fix-template` explanation ignores the selector-side fix. | Mentions both, and why the template side is preferred. |
| 12 | minor | Owner goal only accepts `describe pod sprout-api-…`. | Also plain `describe pods` and `get pod sprout-api-… -o yaml/json`; test in `puzzle.test.ts`. |
| 13 | minor | SIMPLIFICATIONS: managedFields are hidden by kubectl by default; pod CIDR index is 0-based. | Both rows corrected. |

### Learner reviewer: 0 critical, 4 major, 11 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | Fixing the selector instead of the template strands the `no-hand-made` goal. | Goal judges Pods by image, not label; brief and hint 2 say to keep `app=sprout-web`; lesson says why the template side changes. Test: the selector fix solves the puzzle. |
| 2 | major | The puzzle wants `describe pod` → Controlled By, but the lesson shows a 130-line `-o yaml`. | `describe pod` with Controlled By highlighted comes first; `-o yaml` follows with "ignore the rest for now"; goal widened (technical 12). |
| 3 | major | "Moves the Pods over" contradicts "Kubernetes never moves a running Pod". | See technical 3. |
| 4 | major | "Inside a ReplicaSet" packs too much in. | Owner references moved to the start of "Owners and garbage collection". |
| 5 | minor | "Hash" never explained. | One-sentence gloss. |
| 6 | minor | Annotations in `describe rs` unexplained. | One sentence: bookkeeping for updates, ignore for now. |
| 7 | minor | AGE jump after the delete. | Note under the transcript. |
| 8 | minor | Kit's "Deployments all the way down", "bare Pod". | "nothing important runs as a hand-made Pod. Everything gets a Deployment." |
| 9 | minor | Brief's first task vague. | "check who owns one of sprout-api's Pods (`kubectl describe pod`, Controlled By)". |
| 10 | minor | Pod template also drops `apiVersion` and `kind`. | Said so. |
| 11 | minor | Missed link to lesson 7's re-adoption. | One sentence linking it. |
| 12 | minor | Rosa's voice flat. | "The API always gets a new Pod when one disappears! Why doesn't the website get one too?" |
| 13 | minor | "The website keeps running the whole time" claims too much before Services. | "there are always website Pods running". |
| 14 | minor | `adopt` "running" is fuzzy. | "How many Pods… are there". |
| 15 | minor | "deprecated" in an explanation. | "aren't going away". |

Majors were found, so round 2 runs.

## Round 2 (2026-12-26)

Fresh reviewers, same inputs and checklist.

### Technical reviewer: 0 critical, 0 major, 7 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | minor | `-o yaml` doesn't print the "whole" object (managedFields hidden). | "prints the stored object (kubectl leaves out a few bookkeeping fields)". |
| 2 | minor | "No controller is watching it": the scheduler and kubelet watch every Pod. | "no controller owns it, so nothing replaces it". |
| 3 | minor | GC deletes dependents only when all owners are gone. | "objects whose owners are all gone". |
| 4 | minor | The Deployment controller paces a rollout, not the ReplicaSets; "a few at a time" is the default strategy only. | "scales the new ReplicaSet up and the old one down, a few Pods at a time by default". Reuse on rollback is in lesson 9. |
| 5 | minor | "`replicas` and `selector` are what the ReplicaSet will use" vs the hash label. | "passes `replicas` and `selector` on to its ReplicaSet (adding the hash label to the selector)". |
| 6 | minor | "Must match" could read as "identical". | "every label in the selector must be on the template (the template may have more)". |
| 7 | minor | Pods ignoring SIGTERM may still be Terminating at exactly 30 s. | Garbage-collection transcript waits 35 s. |
| – | polish | Brief should remind that `api-2` runs the website; sources for the controller manager and `kubectl describe`. | Both added. |

### Learner reviewer: 0 critical, 1 major, 14 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | Story: sprout-api was never shown becoming a Deployment, and lesson 7's hand-made API Pods vanish. | Theo: "Kit turned sprout-api into a Deployment last week, like that test run, and cleared out my hand-made API Pods." |
| 2 | minor | "Owners and garbage collection" also holds "Why a Deployment on top?". | Moved to the end of "Inside a ReplicaSet"; `why-deployment` links there. |
| 3 | minor | "No controller is watching it". | See technical 2. |
| 4 | minor | Lesson 7 re-adoption needs the released Pod to have lost its owner reference. | Said so. |
| 5 | minor | Selector "used by the ReplicaSet" vs the hash label. | See technical 5. |
| 6 | minor | "next to what you already know". | "Most of it you've seen before". |
| 7 | minor | UP-TO-DATE and AVAILABLE unexplained. | "matter during updates (lesson 9)". |
| 8 | minor | Owners used before they're taught. | "(owners are the next step)" in the caption. |
| 9 | minor | Scaling a ReplicaSet by hand isn't taught yet. | "(lesson 9 shows `kubectl scale`)". |
| 10 | minor | `delete pod` waits 30 s, `delete deployment` returns at once. | One paragraph explaining what kubectl waits for. |
| 11 | minor | Pod template term tagged late. | Tagged and glossed at first use in step 1. |
| 12 | minor | The puzzle's fix is word for word the lesson's. | Theo's draft now has `app: sprout-website`. |
| 13 | minor | Owner goal misses `describe pods -l …`, `get pods -o yaml`, `-o=yaml`. | `showsOwner` accepts them; tests. |
| 14 | minor | Brief: `api-2` runs the website. | "(the misnamed website Pod from lesson 7)". |
| 15 | minor | "Watcher" metaphor must not become a technical claim. | Lesson text no longer says "watching"; the story keeps the metaphor. |

A major was found, so round 3 runs.

## Round 3 (2026-12-26)

Fresh reviewers, same inputs and checklist.

### Technical reviewer: 0 critical, 0 major, 9 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | minor | A Deployment's selector is immutable after creation. | "only before the Deployment exists: its selector can't be changed afterwards"; same in the `fix-template` explanation. |
| 2 | minor | Adoption also takes Pods whose owner isn't a controller. | "no controller owner" in the lesson and quiz. |
| 3 | minor | The Deployment sets each ReplicaSet's replicas separately during a rollout. | "sets its ReplicaSet's replicas (outside updates, the same number) and passes on the selector". |
| 4 | minor | A rollback reuses an old ReplicaSet. | "(or reuses an old one whose template matches)"; lesson 9 shows it. |
| 5 | minor | kubectl hides only `managedFields`. | Said so. |
| 6 | minor | Glossary: "whose owner is gone". | "whose owners are all gone". |
| 7 | minor | AVAILABLE matters outside updates too. | "AVAILABLE counts Pods that are ready to serve, and UP-TO-DATE matters during updates". |
| 8 | minor | "(lesson 9 shows `kubectl scale`)" reads as scaling a ReplicaSet. | "(say with `kubectl scale rs …`) … Lesson 9 scales the Deployment instead." |
| 9 | minor | Template hash collisions. | "almost always a different code". |

### Learner reviewer: 0 critical, 1 major, 9 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | The Deployment goal passes if the selector is changed to Theo's label, against the brief. | Goal also requires the template label `app=sprout-web`; label and hint 2 say so; the test now asserts the selector route fails. |
| 2 | minor | "Last week" clashes with lesson 7's "last night"; "that test run" is vague. | "After we sorted out the labels, Kit turned sprout-api into a Deployment, like the fire drill's test run." |
| 3 | minor | Why the replacement starts at once. | "a Pod that is being deleted no longer counts". |
| 4 | minor | Why the Deployment delete doesn't wait. | "has no containers to stop". |
| 5 | minor | "Other direction" suggests owners store references. | "The same references are also read the other way round". |
| 6 | minor | `blockOwnerDeletion` unexplained. | Caption: "garbage-collection bookkeeping". The long YAML stays: it shows where the reference lives. |
| 7 | minor | Ambiguous "it"s in the re-adoption sentence. | Rewritten in three sentences. |
| 8 | minor | Heal goal only accepts a delete by name. | Kept: the goal label says to delete by name, and a selector delete is recorded per Pod name too. |
| 9 | minor | `why-deployment` wrong options contradict the text just read. | Replaced with "spreads Pods across nodes" and "only a Deployment can be scaled". |
| 10 | minor | Kit: "Everything gets a Deployment" will be false (Jobs, StatefulSets). | "Every app we keep running gets a Deployment." |

Round 3 is the last round. No critical findings; the one major is fixed and tested. Lesson 8 is done.
