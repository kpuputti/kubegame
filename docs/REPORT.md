# kubegame v1 report

Built unattended on branch `kpuputti/v1`, following `docs/PLAN.md` (M0–M11).
This report sums up what exists, where it differs from `docs/DESIGN.md` and
why, and what to do next.

## What was built

**The course.** 11 lessons, from "it works on my laptop" to a launch-day
outage, as in DESIGN's curriculum. Each lesson follows the same shape:

- a story hook with the Sproutwise team;
- 2–4 explainer steps, whose terminal output comes from the simulator;
- one sandbox puzzle with goals, rules and three hint levels;
- a quiz of 3–5 questions (choice, predict-the-outcome played out in the sim,
  and fix-the-YAML or fix-the-command checked in the sim).

About 80% unlocks the next lesson. A cheat sheet builds itself from the
lessons you've finished. Progress lives in localStorage with a versioned
schema and export/import.

**The simulator** (`src/sim/`) is pure TypeScript, seeded and deterministic.
- *Kubernetes objects*: Pods, ReplicaSets, Deployments, Services (ClusterIP,
  NodePort), EndpointSlices/Endpoints, Nodes and Events.
- *Controllers*: scheduler, Deployment and ReplicaSet controllers (rolling
  updates, rollbacks, adoption), an EndpointSlice controller, kubelets and the
  node lifecycle (heartbeats, NotReady, taint-based eviction, power loss and
  return).
- *Networking*: DNS for Services, Pod IPs, app-to-app calls through Services,
  and curl to NodePorts.
- *Docker*: a separate Docker engine with images, layers, build cache, a tiny
  Dockerfile interpreter, containers, ports, logs and a registry.

**The CLIs.**
- `kubectl`: get (wide/yaml/json, `-l`, `--show-labels`), describe, apply,
  create, run, expose, scale, delete, logs (`--previous`), label, set image,
  rollout status/history/undo/restart, events, explain.
- `docker`: build, images, run, ps, logs, stop, rm, pull, push, tag.
- Unsupported commands and flags say so.

**The UI.**
- Terminal with history, tab completion and type-ahead.
- CodeMirror YAML editor with lint from the sim's validator, loaded lazily.
- Animated SVG cluster diagram that stays readable at 30+ Pods, with request
  dots through Services.
- A control-plane layer you can step through.
- Time controls and a filterable controller-reasoning log.

## How it was checked

- **Real ground truth.** `fixtures/real/` holds output captured from a real
  kind cluster (kubectl v1.38 client) and Docker 29: 25 docker files, 59
  kubectl files and 4 hand-captured notes. Golden tests play one continuous
  story against them, and every known difference is listed in
  `docs/SIMPLIFICATIONS.md`.
- **Reviews.** Every lesson went through review rounds with two fresh
  reviewers: a technical one, checking claims against kubernetes.io and
  docs.docker.com, and a learner one. Logs are in `docs/reviews/`. Then two
  final reviewers read the whole course (`docs/reviews/course-final.md`).
  Every critical and major finding was fixed.
- **`pnpm verify`.** Runs typecheck, lint, Prettier, 616 unit tests, the
  production build, and 24 Playwright tests against `vite preview`:
  - a playthrough of every lesson, and of the whole course 1→11 from a fresh
    profile;
  - axe accessibility checks and a keyboard-only lesson;
  - a long-task check on lesson 10's animation;
  - a sub-path build (`BASE_PATH=/kubegame/`).

## Deviations from DESIGN.md

| DESIGN says | Built | Why |
| --- | --- | --- |
| Lessons of about 10 minutes | 15–25 minutes, labelled honestly | Accurate, reviewed content took more room. The final learner review measured 20–35 minutes, so the densest parts were trimmed and `minutes` set to realistic values. |
| Visual checks with the Chrome DevTools MCP (Lighthouse, traces) | Playwright specs with reviewed screenshots, axe-core and a PerformanceObserver long-task check | The DevTools MCP disconnected during M4 and never reconnected. The automated versions run on every `pnpm verify`. Zero axe violations is stricter than a Lighthouse score of 95. |
| The same image behaves the same everywhere | `sprout-web:1.0` needs `API_URL` in lesson 3 but not in the cluster (lessons 7–8) | Requiring it would mean `env` blocks before lesson 10 teaches them. Flagged with a Simplified callout in lesson 7. |
| Simulated cluster mirrors a real one | No control-plane node or system Pods; lesson 5 shows real kind output instead | Keeps the diagram about the learner's apps. The real shape is shown and called out. |
| Kubernetes v1.38 | Fixtures captured with the v1.38 kubectl client against v1.37 nodes | The local kind (v0.33.0) created v1.37 nodes. The sim reports v1.38, and lesson 5 notes the difference. |

Every smaller choice made along the way is in `docs/DECISIONS.md`: one line
each, with the reason.

## Simplifications

`docs/SIMPLIFICATIONS.md` lists every known difference from real
Kubernetes and Docker. The ones a learner can notice
carry a "Simplified" callout in the lesson where they show up. The main
themes:
- a fixed image catalogue;
- only the `default` namespace and the kinds above;
- container behaviour from per-image models instead of real programs;
- `kubectl run -i` printing once;
- node power loss without restart counts going up;
- NodePorts reachable from the course terminal, as on Linux with kind.

None of them states something false about real Kubernetes or Docker. Every
row says what the real behaviour is.

## Open items

`docs/BLOCKED.md` doesn't exist: nothing was blocked. Minor review findings
kept on purpose are listed with their reasons in each review log (e.g.
`docs/reviews/course-final.md`, technical #8 and learner #10–11).

## Suggestions for v2

- **Content.** DESIGN's "later" list fits the existing extension points:
  ConfigMaps and Secrets (the `env` machinery is there), probes (readiness
  already drives endpoints), resource requests and limits, Namespaces,
  Jobs, and Ingress or Gateway after NodePort.
- **A load balancer lesson.** Lesson 10's callout and win line set it up;
  `type: LoadBalancer` is currently rejected.
- **Make `sprout-web:1.0` consistent.** Once `env` is taught earlier,
  require `API_URL` in the cluster too and drop the lesson 7 callout.
- **Shorter lessons.** Split the densest lessons (6, 8, 9, 10) in two to get
  back to about 10 minutes each, now that the content is reviewed.
- **Re-capture fixtures on a v1.38 kind node image** once one exists
  (`scripts/capture-fixtures.sh`, see `docs/FIXTURES.md`).
- **Run Lighthouse and a DevTools trace** when the MCP is available, to
  confirm the automated checks.
- **A mobile layout**, out of scope for v1.
