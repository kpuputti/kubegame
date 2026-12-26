# Decisions log

One line per decision made while building unattended: decision + reason.

## Versions (M0, 2026-12-26)

Node 24.24.0, pnpm 12.30.1, Vite 8.4.6, React 19.3.1, react-router 8.5.5,
TypeScript 6.0.3, ESLint 10.17.0, typescript-eslint 8.77.0,
eslint-plugin-react-hooks 7.1.1, Prettier 3.10.3, Vitest 5.1.2,
Playwright 1.66.1, @mdx-js/rollup 3.1.1, CodeMirror 6 (codemirror 6.0.2,
@codemirror/lang-yaml 6.1.4), Motion 15.0.3, yaml 2.9.1. Local tools:
kubectl v1.38.0, kind v0.33.0, Docker Engine 29.10.2.

## Decisions

- TypeScript 6.0.x instead of 7.1 (latest): typescript-eslint 8.77 only supports `typescript <6.1`; lint with type-aware rules matters more than the native compiler.
- Hash routing (`createHashRouter`): the build stays a static site that works from any sub-path with no server rewrites; `BASE_PATH` env sets Vite's `base`.
- Playwright browsers installed into `node_modules` (`PLAYWRIGHT_BROWSERS_PATH=0`) so nothing is written outside the repo; run `pnpm e2e:install` after `pnpm install`.
- e2e runs against `vite preview` of the production build, so every e2e run also proves the static build.
- Fonts are self-hosted via Fontsource (Inter Variable, JetBrains Mono): no network requests to font CDNs.
- CSS Modules + CSS custom properties for styling: no extra dependency, tokens live in `src/ui/theme/tokens.css`.
- Prettier check is part of `pnpm verify` so formatting never drifts.
- API-side controllers settle right after each `kubectl` write (`settleControllers`), kubelets only on ticks: matches what a learner sees on a real cluster (controllers react in milliseconds) while keeping container lifecycle visible step by step.
- Simulated cluster nodes are created 300s before the sim clock starts: node ages and startup events look like a freshly created kind cluster, as in the fixtures.
- `kubectl run -i` prints the output once (the attached-in-time form), not the duplicated output of the attach race seen in the fixtures: both are real, the single form is clearer.
- busybox `nslookup`/`wget` answers are fixed when the container starts: keeps container behaviour a pure function of start-time state; commands that sleep first are rare in lessons.
- The crash-loop timeline is checked by a tolerance test (restarts ±1, allowed statuses, both Error and CrashLoopBackOff seen), not exact matching: real kubelet sync timing is not deterministic.
- `-o jsonpath` stays out of scope (DESIGN lists `wide|yaml|json`); the golden fixture's jsonpath block is a documented known difference.
- The terminal's working directory is `/workspace` (lesson files live there); builtins are `help`, `clear`, `echo`, `pwd`, `ls`, `cat`, `curl`: enough to inspect lesson files and hit published Docker ports, nothing a learner might mistake for a full shell.
- Unknown commands print `kubegame: X: command not found. Type \`help\`…` (not `bash:`), and pipes, redirection, `;`, `&&` and `$(…)` get a kubegame "not supported" message: the prompt is a simulator, so say so instead of pretending to be bash.
- `/playground` is registered only when `import.meta.env.DEV` and loaded lazily, so the production bundle doesn't contain it (checked in `dist/`).
- The control plane layer is a panel above the diagram (the diagram's `overlay` slot) rather than drawn over the pods: at 30+ pods a drawing on top would hide them.
- Terminal Tab completes, except on an empty line, after Escape, or with Shift+Tab, where it moves focus: Tab completion must not become a keyboard trap.
- Fault buttons (kill/restore node) go through `SimSession.mutate`, which clones the state, so React sees a new snapshot. The diagram shows a killed node as "powered off" straight away, while its Ready badge follows the API (NotReady only after the node-monitor grace period).
- Dev-only browser checks live in `e2e-dev/` (`pnpm e2e:dev`, against the running dev server). The DevTools MCP disconnected mid-way through M4, so the M4 gate's scenario, console, keyboard and long-task checks are automated there; they also stay useful as a regression harness.
- Lesson files: `lesson.mdx` is one top-level `<Story>` plus 2–4 `<Step id title>` blocks. The shell splits them by calling the MDX component without a wrapper (it then returns the top-level fragment), so authors write one file and a test checks there is no stray content.
- Puzzle goals and rules are plain predicates on `{state, history}`. Shared helpers (`src/lessons/goals.ts`: `readyPodsWith`, `deploymentReady`, `noManualPodDeletes`, `useAManifest`, …) keep puzzles short and readable.
- Reference solutions are terminal lines, plus `@write <path>` to put a solution file in the workspace, so a manifest-based solution is tested the same way a learner would do it.
- Quiz pass mark: "about 80%", rounded to the nearest question (2/3, 3/4, 4/5). Rounding up would demand a perfect score on 3- and 4-question quizzes.
- Quiz scoring counts the first submission of each question. The first attempt keeps the authored order; every retry shuffles questions and options.
- The puzzle clock starts playing at 1× (`autoplay`, default on), so the cluster reacts to commands without the learner first finding the play button.
- Progress is schema version 1, with a tested migration runner (`migrateDoc`) for future versions. Unreadable stored progress is kept under `kubegame.progress.unreadable` before starting fresh.
- Lesson phases are in the URL (`?phase=explain&step=1`). Phases the learner hasn't reached redirect back, and a lesson whose prerequisites aren't complete shows a locked page.
- `.mdx?raw` imports skip the MDX compiler (a wrapper in `vite.config.ts`), so lesson tests can read lesson source through Vite as the golden tests do, with no Node APIs.
- Lesson gate playthroughs run as Playwright specs with screenshots, because the DevTools MCP is disconnected in this session. They are also the lesson's e2e test (definition of done, step 6).
- Lesson 6 was built first as the M6 vertical slice with no prerequisites; now that lesson 5 exists, it requires `05-cluster-architecture`.
- Sproutwise's images live on a fictional team registry `registry.sproutwise.example` (reserved `.example` domain, `src/content/images.ts`). It behaves like a plain registry: an unknown image is `not found`.
- Explainer output comes from the simulator, never hand-written: `<Transcript lines={[…]} files={{…}} highlight={[…]} />` runs the lines on a fresh seeded cluster (`@wait N` lets time pass; `@edit <file> <old> -> <new>` changes a working-directory file and shows a note, so an apply → edit → apply flow needs no hand-written output) and can highlight lines in long output. Output therefore always matches the golden-tested sim.
- MDX uses remark-gfm, so lessons can use Markdown tables.
- Puzzle solutions and `runLines` accept `@wait N`, so a reference solution can wait for the cluster (e.g. read logs once a Pod runs).
- The `useAManifest` rule (and lesson 6's own rule) allows deletes and ignores failed commands: deleting and re-applying is a manifest workflow, and a rejected command changed nothing.
- Predict-the-outcome play-outs take at most about 6 seconds (several sim seconds per frame for long scenarios), so a 5-minute scenario doesn't keep the learner waiting.
- Lesson 6's real-world check needed two behaviours not in the M1 capture (changing a Pod's image; a misspelt Docker Hub repository). They were captured by hand on a one-node kind cluster (`fixtures/real/k8s/pod-image-change.txt`, `pod-bad-repo.txt`), with golden scenarios and documented known differences for the one-node cluster.
- Lesson e2e specs fail on console warnings as well as errors; the lazy routes got a `HydrateFallback` because React Router warned on a direct load.
- Lesson 6 keeps 4 steps (DESIGN caps 2–4): the crash-loop example sits in step 2 beside `kubectl logs` rather than in its own step, to spread the load without a fifth step.
- Docker lessons draw the machine with a shared `DockerDiagram` (HTML, not SVG): images as layer stacks (base image block, then each filesystem layer marked built or cached), containers with state and ports, optionally a registry. Used by `<DockerView>` in explainers and by puzzles with `docker: { host, registry }`. Cached vs built is read from layer creation times, so it always matches the build output.
- The course's Docker world (Sproutwise source files, team-registry images, app programs) lives in `src/content/world.ts`; transcripts and views reach it through `docker` / `workspace` props, so lessons never repeat app code.
- The team registry `registry.sproutwise.example` accepts pushes with no login (DockerState.teamRegistries): `docker login` is not modelled, and the story says Kit has set up access.
- Puzzle editors can hold several files; non-YAML files (Dockerfile, app code) are plain text, saved as you type, with no Apply button.
- `ProgramSpec.requiresEnv` lets a lesson app exit with its own error when an env var is missing (lesson 3's crash).
- Every puzzle has `win` lines (the small win the characters notice, STORY tone guide), shown in the "Puzzle solved" dialog; the validator requires them. Lessons end on the puzzle and quiz, so this is where the win lands.
- Lesson prose element styles use `:where(.prose)` (zero specificity) so embedded components keep their own styling.
- Docker pull progress follows real Docker 29 non-TTY output in a fixed order (hand capture `pull-fresh.txt`); `docker images` shows `U` for images used by any container.
- Predict questions may set `expectsError: true` when the error is the outcome to predict (e.g. `docker run` of a missing tag); the DoD test then requires a failure instead of none. Reason: "what happens?" questions about errors are core teaching, and the outcome is still computed by the sim.
- COPY/ADD layers record the build-context paths they copied (`DockerLayer.copied`). Reason: puzzle goals judge what a layer did, so any valid Dockerfile wins (`package*.json`, `./server.js`, globs) instead of matching instruction text.
- Code ligatures are off app-wide (`font-variant-ligatures: no-contextual`). Reason: JetBrains Mono drew BuildKit's `=>` as an arrow; terminal output and code must show the real characters.
- Push: "already exists" is per repository and the attestation blob is one shared digest, as captured on Docker 29 (`push-repos.txt`); cross-repository mounts are not modelled. Reason: the old sim showed base layers as already present on a new repository, which is false.
- Lesson sources may also cite `https://pkg.go.dev/github.com/distribution/reference`. Reason: the official `docker image tag` page names it "the canonical definition of the format" for image names, and no docs.docker.com page states the registry-host rule (dot, port or localhost).
- The terminal keeps type-ahead: lines entered while a slow command's output is still playing run in order afterwards. Reason: real terminals buffer typed input; dropping it silently (found with `docker stop`'s 10 s wait) loses the learner's commands.
- Lesson 3's sprout-web reads `API_URL` and the browser (not the web container) calls sprout-api at `http://pebble:8080`. Reason: teaches -e and a crash without container-to-container networking, which the Docker sim doesn't model and the course doesn't need before Kubernetes Services.
- The team registry carries sprout-api 1.0/1.1 and sprout-web 1.0 only when a lesson asks (`apps: true`), from lesson 3 on. Reason: lesson 2's puzzle pushes sprout-api:1.1 itself.
- sprout-api's sample source has no CORS header, though a real browser on `http://pebble` calling `http://pebble:8080` would need one: the course never runs a real browser, and the extra line would distract in lesson 2 where the source is shown.
- Lesson 3's page goal needs a successful curl (to localhost, 127.0.0.1 or pebble) made after the command that started the current `web`, judged by history order: a curl from an earlier, wrong `web` doesn't count.
- Lesson 4 shows a Deployment replacing a deleted Pod and moving work off a dead node, before lesson 8 teaches Deployments: the desired-state lesson needs a loop the learner can see. Lesson 8 must present self-healing as how lesson 4's demo works and name the ReplicaSet controller as the one that creates Pods.
- Lesson 4's puzzle starts with one copy of sprout-api 1.1 already running, so the only change is `replicas`: changing the image as well would start a rollout (old ReplicaSet scaled first, then replaced), which lesson 9 teaches.
- Lesson 4's heal goal accepts any Pod deletion after the learner's first apply: every sprout-api Pod belongs to the Deployment, so any deletion shows a replacement.
- `@node-down` / `@node-up` script directives inject node faults in transcripts, live views, predict play-outs and reference solutions (one parser in `src/lessons/directives.ts`).
- Lesson 5 shows real kind output (`get nodes`, `get pods -n kube-system`) as static text blocks, copied from `fixtures/real/k8s/`: the simulated cluster has no control-plane node, and showing the real thing beside a Simplified callout teaches the true shape.
- Lesson 5's puzzle opens 270 s after node-3 is unplugged, so the replacement Pod appears about 80 s in: long enough to look around first. The "Plug node-3 back in" button stays disabled until the replacement is running (shared `availableWhen`), so the learner can't strand the puzzle. A test pins the timing.
- Lesson 5 stops after review round 3 (the 3-round limit): round 3's majors are fixed and checked by unit tests and the e2e spec, not by a fourth review. Three minors stay open, with reasons in `docs/reviews/05-cluster-architecture.md`.
- The control plane layer starts paused and is stepped by hand ("Next step →"), with "Play steps" giving each caption reading time: learners in round 3 couldn't keep up with auto-advance.
- `selectedExactly` (shared goal) needs a selector that both printed exactly the wanted Pods and still selects exactly them now, so a selector that only worked while labels were wrong doesn't count.
- In the cluster, `sprout-web:1.0` runs without `API_URL` (in lesson 3's Docker world it exits without it): requiring it would need `env` (taught in lesson 10) in every `kubectl run` / `create deployment` of lessons 7–8, and no cluster lesson loads the 1.0 page, so nothing a learner sees depends on it.
- An upstream answer must contain what the app expects (`upstream.expects`): sprout-web 1.1 pointed at its own Service would otherwise get its own page back and look healthy.
- The terminal shows output that starts with a column header (`NAME   READY …`) without wrapping, and the pane scrolls sideways; other output still wraps. Wide tables stayed readable at 1280 px this way.
- `pnpm verify` also builds with `BASE_PATH=/kubegame/` and plays lesson 1's puzzle from that sub-path (`e2e:subpath`), so the static-hosting setup stays tested.
- Build size: each lesson is its own chunk and the CodeMirror editor (about 430 kB, the largest dependency) loads lazily with the first puzzle or fix question, leaving the entry chunk at about 360 kB (110 kB gzipped). The lesson 10 long-task check runs in `pnpm verify` (`e2e/perf.spec.ts`, Playwright's performance observer) instead of a DevTools trace, because the DevTools MCP is disconnected.
- Accessibility is checked with axe-core (the engine behind Lighthouse's accessibility score) in `e2e/a11y.spec.ts`, with zero violations allowed (WCAG 2.0–2.2 A/AA plus best practices) on the course map, every phase of lesson 1, lesson 10's puzzle, explainer and quiz, and the cheat sheet; plus a keyboard-only playthrough of lesson 1. Token contrast (text and status colours, plain and on badge tints) is a unit test. Lighthouse itself needs the DevTools MCP or a Chrome install outside the repo; zero axe violations is stricter than a score of 95.
- The M11 full-course playthrough is `e2e/course.spec.ts` (lessons 1→11 from a fresh profile, in `pnpm verify`) plus each lesson's spec with screenshots reviewed at 1280×800, because the DevTools MCP is disconnected. It found one bug (the "Puzzle solved" dialog spilled past the window with lesson 11's win text), fixed with a regression check in `e2e/lesson-11.spec.ts`.
- Lesson `minutes` show realistic times (15–25 minutes: reading, puzzle and quiz) instead of DESIGN's "about 10": the final learner review measured 20–35 minutes, and an honest label keeps learners from giving up. The densest parts were trimmed, but accuracy notes from the review rounds stay, so lessons remain longer than 10 minutes.
- Course map lesson links have no `aria-label`: the visible card text (with a visually hidden "Lesson N:") is the name, because axe's label-content-name-mismatch flagged a label that left out visible text.
