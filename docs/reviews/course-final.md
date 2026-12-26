# Final course review (M11)

Two fresh reviewers read all 11 lessons together, after every lesson had
passed its own review rounds: a technical reviewer (consistency across
lessons, terminology, contradictions, simplifications) and a learner
reviewer (pacing, difficulty curve, story arc).

## Technical (2026-12-26)

0 critical, 1 major, 14 minor.

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Major | `sprout-web:1.0` exits without `API_URL` in lesson 3 but runs without it in lessons 7–8. | Simplified callout in lesson 7 where it first runs in the cluster; new SIMPLIFICATIONS row; the reason (needing `env` before lesson 10) was already in DECISIONS. |
| 2 | Minor | Lesson 3 describes a browser reading the API from another origin, which the sample `server.js` (no CORS header) wouldn't allow. | "…if the API allows pages from another address to read its answers, which a real API has to set up." |
| 3 | Minor | Lesson 5's real kind output shows v1.37.0 next to v1.38 sim output. | Note under the capture: kind's v1.37 node image; the course's cluster runs v1.38. |
| 4 | Minor | Lesson 6: `Error` vs `CrashLoopBackOff` timing. | "Right after an exit, and through the short early waits, STATUS shows `Error` … During the longer waits … `CrashLoopBackOff`." |
| 5 | Minor | Lesson 6 step "Your first manifest" clashes with lesson 4. | "Your first Pod manifest". |
| 6 | Minor | Lesson 6 quiz says controllers "come in lesson 8". | "You saw a controller that keeps Pods running in lesson 4; lesson 8 covers them in detail." |
| 7 | Minor | Lesson 6 moves in `sprout-api:1.0` after lessons 2–5 ran 1.1. | Lesson 6's puzzle uses 1.1. (Lesson 7's `web-old` keeps 1.0 on purpose: it's a leftover.) |
| 8 | Minor | sprout-api's Pulled event says 48 MB; lesson 2's `docker images` says 63.7 MB. | Kept: the kubelet reports the size the container runtime gives, which needn't equal Docker's content size, and no lesson compares them. |
| 9 | Minor | Lesson 9: "a page loaded from a 2.0 Pod" (sprout-api serves JSON). | "a client that got an answer from a 2.0 Pod might get its next one from a 1.1 Pod". |
| 10 | Minor | "Endpoints" means matching Pods in one place and ready matching Pods elsewhere. | Lesson 10: Endpoints are the ready matching Pods; an EndpointSlice lists every matching Pod with its readiness. |
| 11 | Minor | `kubectl expose` vs Dockerfile `EXPOSE`. | One sentence in lesson 10. |
| 12 | Minor | SIMPLIFICATIONS callout columns say only "Yes". | Named the lessons (Resource kinds, Service types). |
| 13 | Minor | SIMPLIFICATIONS contradicts itself on `-n kube-system`. | Namespaces row mentions the exception. |
| 14 | Minor | Docker commands that aren't modelled have no callout. | Simplified callout in lesson 3 (`start`, `restart`, `exec`). |
| 15 | Minor | The cheat sheet lists repeated commands several times. | `buildCheatSheet` keeps a command's first entry (unit test). |

## Learner (2026-12-26)

0 critical, 4 major, 16 minor.

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Major | Lessons take about twice their stated minutes. | `minutes` set to realistic values (15–25, reading plus puzzle plus quiz), and the trims below. Deviation from DESIGN's "about 10 minutes" recorded in DECISIONS and REPORT. |
| 2 | Major | Lesson 4 introduces too much at once. | Dropped the stacked parentheticals in `loop`, the 30 s/50 s AGE explanation in `heal`, and the extra clean-up aside. The 50 s / 5 min timeline stays: lesson 4's quiz and puzzle use it. |
| 3 | Major | Lesson 10 is the densest lesson and its puzzle is harder than the finale's. | `services.yaml` starts with Theo's sprout-api Service, so the learner writes only the NodePort Service; test-Pod flags, DNS search list and the networking callout cut to a sentence or two each. |
| 4 | Major | Lesson 11's explainer and quiz show the exact outage the puzzle uses. | The `follow` step now follows a different fault (a wrong `targetPort` on sprout-api's Service, two hops in), and contrasts it with an empty Endpoints line; the fix question uses sprout-api's Service selector. |
| 5 | Minor | Lesson 5's `failure` step names taint effects and tolerations. | Cut to one sentence about two `unreachable` taints. |
| 6 | Minor | Lesson 4 and lesson 11 ask the same node-down question. | Lesson 11's question now asks why the Pod list and the Deployment disagree. |
| 7 | Minor | Lesson 11 corrects lesson 6 about `Unknown`. | The caveat moved to lesson 6's phases paragraph; lesson 11 just refers to it. |
| 8 | Minor | `sprout-web:1.0` differs between lesson 3 and the cluster. | Same fix as technical #1. |
| 9 | Minor | Lesson 6 uses sprout-api 1.0. | Same fix as technical #7. |
| 10 | Minor | Lesson 3's browser-fetch paragraph adds early load. | Kept: it explains why lesson 3's `API_URL` uses `pebble:8080`, which the `-e` puzzle depends on. |
| 11 | Minor | Lesson 2's puzzle is a step up from lesson 1's. | Kept: the hints cover it, and push is lesson 2's objective. |
| 12 | Minor | Lesson 8 re-explains lesson 7's adoption trick. | One sentence: unowned matching Pods are adopted, but a Deployment's ReplicaSet also needs `pod-template-hash`. |
| 13 | Minor | Lesson 9's scale-down order and "pending termination" paragraph are too detailed. | One sentence each. |
| 14 | Minor | Lesson 11's hint 2 gives everything away. | Hint 2 points at the three areas; hint 3 has the diagnosis and the steps. |
| 15 | Minor | Lesson 5 version mismatch. | Same fix as technical #3. |
| 16 | Minor | Eight story lines have more than two sentences. | Merged into at most two sentences each (lessons 1, 2, 3, 4, 6, 7). |
| 17 | Minor | Kit's load-balancer line deflates the finale. | Removed; lesson 10's win line and callout already make the point. |
| 18 | Minor | Lesson 9 brief: "his stuck release" reads as Kit's. | "Theo's stuck release". |
| 19 | Minor | Lesson 1: Kit says "let's pack", the brief says Theo packed it. | "Theo took Kit's advice and packed the script…". |
| 20 | Minor | Lessons 1–2 explain more tool output than first-timers need. | Lesson 1's pull lines cut to "you can ignore the other lines"; lesson 2 already says which parts to ignore. |
