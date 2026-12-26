# kubegame design

An interactive, gamified website for learning Kubernetes from zero, built for
personal learning. It must be polished and easy to extend with more depth later.

## Decisions (made with the owner, do not revisit)

| Area | Decision |
|---|---|
| Learner | Starts from zero, including containers. Repetition is fine. |
| Hands-on | Simulated cluster in the browser. No backend. |
| Game style | Puzzle levels inside a story: you are the first platform engineer at a small fictional startup. Light humour. |
| Lesson shape | Story hook → 2–4 visual explainer steps → one sandbox puzzle → quiz. About 10 minutes. |
| Quiz gating | 3–5 questions per lesson. About 80% needed to unlock the next lesson. Wrong answers explain why and link back to the relevant explainer step. Retry with shuffled questions and options. |
| Quiz formats | Multiple choice with an explanation per option; "predict the outcome" (the sim plays it out after you answer); "fix the YAML / command" (checked by applying it in the sim, never by string match). |
| Simulator time | Discrete ticks with play / pause / step / speed. Each controller's decision is shown ("ReplicaSet web-7d4f: 2/3 pods, creating 1"). |
| Controls | kubectl-style terminal plus YAML editor. The diagram updates live. Early lessons have clickable hints that type the command for you. |
| Containers | A simulated `docker` CLI for lessons 1–3, in the same terminal. |
| kubectl fidelity | Supported commands print output that looks like real kubectl (same columns, statuses, error wording). Unsupported commands or flags say clearly that the simulator doesn't support them. |
| Control plane | A layer you can toggle on the diagram: kubectl → API server → etcd → scheduler → controllers → kubelet, with each step animated. Introduced in lesson 5, then off by default. |
| Puzzle checks | Checks the final cluster state, plus optional rules ("don't delete pods by hand", "use a manifest"). Any valid path wins. |
| Hints | Written hints in three levels: nudge → bigger nudge → the full answer. |
| Visuals | Animated diagram of the cluster: nodes as panels, pods as chips, Services as routers with request dots flowing. Dark "dev tool" look with monospace accents and clear status colours. |
| Extras | A cheat sheet / glossary that builds itself from completed lessons. No sound, no free-play sandbox, no mobile layout in v1 (desktop ≥ 1280px wide; narrower should still not break). |
| Stack | React + TypeScript (strict) + Vite, static SPA. MDX for lesson prose. |
| Progress | localStorage with a versioned schema, plus export/import as a JSON file. |
| Hosting | Local `pnpm dev` for now; the build must be a static site deployable anywhere. |
| Name | "kubegame" (working title). |

## Curriculum v1 (11 lessons)

1. **"It works on my laptop"**: processes, dependencies, why containers exist.
2. **Images and layers**: Dockerfile, `docker build`, layers and cache shown visually, registries, tags.
3. **Running containers**: `docker run`, ports, logs, a crash. Then the single server dies at 3am: the motivation for orchestration.
4. **Desired state**: declarative vs imperative, the reconciliation loop.
5. **Cluster architecture**: control plane and worker nodes, components and their jobs; the control plane layer you can toggle.
6. **Pods**: `kubectl run/get/describe/logs/delete`, first manifest, pod phases and container states.
7. **Labels and selectors**.
8. **ReplicaSets and Deployments**: self-healing, ownership.
9. **Scaling and rolling updates**: `scale`, `set image`, `rollout status/history/undo`, maxSurge/maxUnavailable.
10. **Services**: ClusterIP, DNS names, NodePort, endpoints, request dots moving through the diagram.
11. **Finale incident**: a launch-day outage that combines everything.

Later (not v1, but the design must allow it): ConfigMaps, Secrets, probes,
resource requests and limits, Volumes/PVCs, Namespaces, Ingress, Jobs, RBAC,
autoscaling, scheduling.

## Architecture

### Simulator engine (`src/sim/`)

A pure TypeScript module: no React, no DOM, no wall clock, no `Math.random`.

- **State**: a plain serialisable object (API objects in a store keyed by
  kind/namespace/name, with `resourceVersion`, `uid`, `creationTimestamp` in
  sim time, `ownerReferences`, `metadata.labels`, `spec`, `status`).
- **Seeded RNG**: all randomness (pod name suffixes, IPs, scheduling ties)
  comes from a seeded PRNG in the state, so every run is reproducible. Predict
  quizzes and tests depend on this.
- **Tick loop**: `tick(state) → { state, events }`. Each tick runs the
  components in a fixed order: scheduler, controllers (Deployment, ReplicaSet,
  EndpointSlice/Endpoints), kubelets (image pull, ContainerCreating, Running,
  restart backoff → CrashLoopBackOff, Completed, termination), node health.
- **Events**: every component emits structured events with a human-readable
  reason. These feed the "controller reasoning" log, the control plane
  animation, `kubectl describe` Events and `kubectl get events`.
- **Actions**: `apply(state, action)` for API writes (create, apply,
  patch, delete, scale) with real-like validation and error messages.
  Injectable faults for puzzles: kill a node, crash a container, bad image.
- **Docker sim** (`src/sim/docker/`): images with layers and build cache,
  a tiny Dockerfile interpreter (FROM, WORKDIR, COPY, RUN, ENV, EXPOSE, CMD,
  ENTRYPOINT), containers with state, port mappings, logs, a fake registry.
- **Extensibility**: adding a resource kind means adding a type, a
  validator, a controller (optional), kubectl printers and diagram
  rendering, each in its own file, registered in one place.

### CLIs (`src/cli/`)

- A shell-like tokenizer (quotes, `--flag=value`, `-f -` with heredoc not
  needed).
- `kubectl`: `get` (incl. `-o wide|yaml|json`, `-l`, `--show-labels`,
  `-w` not needed), `describe`, `apply -f`, `create`, `run`, `expose`,
  `scale`, `delete`, `logs` (incl. `--previous`), `label`, `set image`,
  `rollout status|history|undo|restart`, `get events`, `explain` (short,
  for supported kinds). Printers reproduce real column layout and age
  formatting.
- `docker`: `build`, `images`, `run` (`-d`, `-p`, `--name`, `-e`), `ps`
  (`-a`), `logs`, `stop`, `rm`, `pull`, `push`, `tag`.
- Golden tests compare simulator output against real output captured from a
  real cluster (see `fixtures/real/`), normalised for names, ages and IPs.

### UI (`src/ui/`)

- **Terminal**: custom React component (history, tab completion for
  commands and resource names, copy/paste, ANSI-free styled output).
- **YAML editor**: CodeMirror 6 with YAML language, lint diagnostics from
  the sim's validator, an Apply button.
- **Cluster diagram**: SVG with animation (Motion). Nodes, pods (status
  colour, restarts badge), ReplicaSets/Deployments as grouping outlines,
  Services with animated request dots, control plane layer you can toggle.
  Must stay readable at 30+ pods.
- **Time controls**: play / pause / step / speed, with the tick counter.
- **Reasoning log**: the stream of controller events, filterable.
- **Lesson shell**: story panel, explainer stepper, puzzle workspace
  (terminal + editor + diagram + goals checklist + hints), quiz view, course
  map, cheat sheet, progress export/import.

### Lessons (`src/content/lessons/NN-slug/`)

Each lesson is a folder that only *configures* shared components:

- `meta.ts`: id, title, order, prerequisites, learning objectives, terms
  and commands introduced (feeds the cheat sheet), and `sources` (official
  doc URLs that back every factual claim in the lesson).
- `lesson.mdx`: story hook and explainer steps; can embed `<ClusterView>`,
  `<Callout kind="simplified">`, etc.
- `puzzle.ts`: initial sim state, goal predicates (end state), optional
  rules, three hint levels, and a **reference solution** (command list) that
  a test runs to prove the puzzle is solvable.
- `quiz.ts`: questions. Predict-the-outcome answers are **computed by
  running the sim** in a test, not only hand-written. Fix-the-YAML answers
  are validated by applying the reference fix in the sim.

### Accuracy model

- Pin the Kubernetes version to the local kubectl client (v1.38) and
  Docker Engine 29.x. Content describes those versions.
- Every simplification of real behaviour is listed in
  `docs/SIMPLIFICATIONS.md` and, where a learner could notice, flagged in
  the lesson with a "Simplified" callout. A simplification must never make
  a statement that is false about real Kubernetes.
- Lesson text is original writing. Official docs are sources, not text to
  copy.
