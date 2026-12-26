# kubegame

An interactive course that takes you from "it works on my laptop" to running
an app on Kubernetes. Eleven short lessons, each with a story, explainer
steps, a hands-on puzzle and a quiz. Everything runs in the browser: a
simulated Docker engine and a simulated Kubernetes cluster answer real
`docker` and `kubectl` commands, and a live diagram shows what the cluster
is doing.

The simulator's output is golden-tested against output captured from a
real kind cluster and real Docker (`fixtures/real/`). The ways it differs
from the real tools are listed in `docs/SIMPLIFICATIONS.md`.

Target versions: Kubernetes v1.38 (kubectl), Docker Engine 29.x.

## Run it

Needs Node.js 24+ and pnpm.

```sh
pnpm install
pnpm dev            # http://localhost:5173
```

Other scripts:

| Script | What it does |
| --- | --- |
| `pnpm verify` | Everything that must pass before a commit: typecheck, lint, format check, unit tests, build, e2e tests, and the sub-path build test. |
| `pnpm test` | Unit tests (Vitest), including the per-lesson checks and the golden tests. |
| `pnpm build` | Static production build into `dist/`. |
| `pnpm preview` | Serve `dist/`. |
| `pnpm e2e` | Playwright tests against the production build. Run `pnpm e2e:install` once first. |
| `pnpm e2e:subpath` | Builds with `BASE_PATH=/kubegame/` and plays a lesson from that sub-path. |
| `pnpm e2e:dev` | Browser checks of the dev-only `/playground` route. |

### Hosting

The build is a static site with hash-based routing, so it needs no server
rewrites. To serve it from a sub-path (for example GitHub Pages at
`https://<user>.github.io/kubegame/`), set the base path when building:

```sh
BASE_PATH=/kubegame/ pnpm build
```

Progress is kept in the browser's localStorage. The course map has export
and import buttons to move it between browsers.

## Project layout

```
src/
  sim/        the simulator: pure TypeScript, no React, no clock, seeded RNG
    kinds/    resource kinds: registry, defaults, validation, schema
    controllers/  scheduler, Deployment, ReplicaSet, endpoints, kubelet, …
    docker/   the Docker engine, Dockerfile interpreter and registry
  cli/        the kubectl and docker command lines, printers, golden tests
  ui/         terminal, YAML editor, cluster diagram, lesson shell
  lessons/    lesson framework: types, loader, puzzle and quiz engines, goal helpers
  content/    the course: lessons, shared images, manifests and the Docker world
  progress/   saved progress, with versioned migrations
e2e/          Playwright tests (one spec per lesson, plus the whole course in order)
fixtures/     real output from kind and Docker, and the inputs used to capture it
docs/         design, plan, decisions, simplifications, story, review logs
```

`docs/DESIGN.md` explains the architecture and the decisions behind it.

## Add a lesson

A lesson is a folder that only configures shared components. If it needs
new behaviour, add that to the simulator or a shared component, with tests.

1. **Make the folder** `src/content/lessons/NN-slug/` (for example
   `12-config-maps/`). The loader picks up every folder there; `order` in
   `meta.ts` decides where it appears.
2. **`meta.ts`** exports `meta: LessonMeta`: `id` (the folder name), `order`,
   `title`, `summary`, `minutes`, `prerequisites` (lesson ids), `objectives`,
   `terms` and `commands` (these feed the cheat sheet), and `sources`:
   kubernetes.io, docs.docker.com or OCI spec URLs that back every claim in
   the lesson.
3. **`lesson.mdx`** starts with a `<Story>` of `<Line who="…">` lines (rules
   and characters in `docs/STORY.md`), then two to four
   `<Step id="…" title="…">` blocks. Inside steps you can use `<Term>`,
   `<Callout kind="simplified">` (required wherever a learner could notice a
   simplification), `<Transcript>` (a terminal session played in the
   simulator, so the output is real sim output), `<ClusterView>` (a live
   diagram) and `<DockerView>`. The components are in `src/ui/lesson/mdx/`.
4. **`puzzle.ts`** exports `puzzle: PuzzleDef`: `setup()` builds the start
   state (use `createState`, `runLines` and `advanceBy` from
   `src/lessons/scenario.ts`), plus the `brief`, the editor files, `goals`
   (checks on the final state and the command history; reusable helpers are
   in `src/lessons/goals.ts`), three `hints`, `win` lines, and a reference
   `solution` (with `solutionFiles` for editor content).
5. **`quiz.ts`** exports `quiz: QuizDef` with three to five questions:
   `choice`, `predict` (the answer is worked out by running `setup` and
   `run` in the simulator) or `fix` (the reference fix is applied in the
   simulator and must pass `check`).
6. **Run the lesson checks**: `pnpm vitest run src/content -u`. Shared tests
   check the structure, that the reference solution solves the puzzle and
   the start state doesn't, that every predict answer matches the
   simulator, that fixes apply cleanly, and that every inline `kubectl` or
   `docker` command in the text runs. `-u` updates
   `src/content/lessons/__rendered__/NN-slug.txt`, a snapshot of everything
   the simulator prints in the lesson; read it to check captions against
   the real output. Put puzzle-specific tests in `puzzle.test.ts` next to
   the lesson.
7. **Check against reality.** Every command and output shown must match a
   fixture in `fixtures/real/` or be checked on the kind cluster. Add any
   new simplification to `docs/SIMPLIFICATIONS.md`.
8. **Add the e2e flow**: a `LessonFlow` in `e2e/flows.ts`, a
   `e2e/lesson-NN.spec.ts`, and the flow in `COURSE` in `e2e/course.spec.ts`.
9. **Review** as described in `docs/PLAN.md` ("Lesson definition of done"):
   a technical and a learner reviewer, logged in `docs/reviews/NN-slug.md`.

## Re-capture the real-output fixtures

Needs Docker and [kind](https://kind.sigs.k8s.io/). The script only touches
its own kind cluster (`kubegame`) and its own containers and images
(prefixed `kgfx-`), and cleans them up when it ends.

```sh
scripts/capture-fixtures.sh          # docker, then k8s
scripts/capture-fixtures.sh docker   # about 1 minute
scripts/capture-fixtures.sh k8s      # about 15 minutes
```

`KUBECONFIG` must point at the project-local `.kube/config`. Then run
`pnpm test`: the golden tests in `src/cli/golden/` compare the simulator
with the new output. `docs/FIXTURES.md` describes the file format, the
normalisation rules and the hand-captured fixtures.

## Add a resource kind to the simulator

Each part lives in its own file; `src/sim/kinds/registry.ts` ties them
together. Taking ConfigMap as an example:

1. **Type**: add the object's interface to `src/sim/types.ts` and to the
   `KubeObject` union (`Kind` is derived from it).
2. **Defaults and validation**: `src/sim/kinds/configMapDefaults.ts` (fill in
   what the API server would) and `configMapValidation.ts` (return
   `FieldError`s with the real API server's wording).
3. **Schema**: describe the fields in `src/sim/kinds/schema.ts`. It drives
   strict field checking on apply and `kubectl explain`.
4. **Register** it in `KINDS` in `src/sim/kinds/registry.ts`: API version,
   group, plural, short names, whether it's namespaced and creatable, and
   its defaults and validator. Remove its names from
   `KNOWN_UNSUPPORTED_RESOURCES` in the same file.
5. **Controller** (optional): a `runXController(state)` in
   `src/sim/controllers/`, called from the tick loop and from
   `settleControllers` in `src/sim/tick.ts`. Controllers must stay pure: no
   clock and no `Math.random` (use `state.rng`).
6. **kubectl output**: a table printer in `src/cli/kubectl/printers/`
   (registered in its `index.ts`) and a describer in
   `src/cli/kubectl/describe/` (registered in its `index.ts`).
7. **Diagram** (if it should be drawn): `src/ui/diagram/layout.ts` and
   `ClusterDiagram.tsx`.
8. **Tests**: unit tests for the controller and validation, and a golden
   scenario. Capture the real output (a block in
   `scripts/capture-fixtures.sh`, or a hand capture as `docs/FIXTURES.md`
   describes) and replay the same commands in
   `src/cli/golden/kubectl.golden.test.ts`.
9. **Document** any difference from real Kubernetes in
   `docs/SIMPLIFICATIONS.md`.
