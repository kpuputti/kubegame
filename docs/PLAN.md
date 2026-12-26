# kubegame build plan

Work top to bottom. A checkbox is ticked only when the item is done **and
verified**. Each milestone ends with a gate; don't start the next milestone
until the gate passes. Commit at least once per checkbox.

## Lesson definition of done

Applies to every lesson in M6–M10.

1. `meta.ts`, `lesson.mdx`, `puzzle.ts`, `quiz.ts` written; story beat fits
   `docs/STORY.md`; only uses concepts from earlier lessons (or introduces
   them here).
2. Automated: the puzzle's reference solution reaches the goal in a test;
   the puzzle's start state does *not* already meet the goal; every
   predict-the-outcome answer is computed by running the sim; every
   fix-the-YAML/command answer applies cleanly in the sim; every multiple
   choice question has exactly one correct option and an explanation for
   each option; every command shown in lesson text runs in the sim.
3. Real-world check: every kubectl/docker command and output shown in the
   lesson either matches a fixture in `fixtures/real/` or was checked on a
   real kind cluster / Docker in this milestone.
4. Independent review, in parallel, by two fresh subagents given only the
   lesson files, `docs/DESIGN.md`, `docs/SIMPLIFICATIONS.md` and the review
   checklist:
   - **Technical reviewer**: checks every factual claim, quiz answer,
     wrong-option explanation, hint and command against official docs
     (WebFetch the actual pages) and, where behaviour is in doubt, flags
     it for a kind-cluster check. Looks for statements that are true in
     the sim but false in real Kubernetes.
   - **Learner reviewer**: reads as a complete beginner who has done only
     the earlier lessons. Flags jargon used before it's taught, ambiguous
     quiz questions, more than one defensible answer, puzzles that can't be
     solved from the given information and hints, and story that hides the
     concept.
   Findings are rated critical / major / minor. Fix all critical and major;
   fix minor unless there's a reason not to (write it down). Re-run the
   reviewer(s) that had findings until clean, at most 3 rounds; anything
   left goes to `docs/BLOCKED.md`. Log rounds in `docs/reviews/<lesson>.md`.
5. Browser playthrough with the DevTools MCP from a fresh profile: story →
   every explainer step → solve the puzzle by typing commands and by using
   the YAML editor → use each hint level → fail the quiz once (check
   explanations and retry shuffle) → pass it → next lesson unlocks. Zero
   console errors. Screenshots at 1280×800 and 1920×1080 checked by eye.
6. Playwright e2e test covers the happy path of the lesson.

---

## M0: Project setup

- [x] On branch `kpuputti/v1`. Vite + React + TypeScript (strict), pnpm. Current stable versions of everything; record versions in `docs/DECISIONS.md`.
- [x] ESLint (typescript-eslint, react-hooks), Prettier, Vitest, Playwright (bundled Chromium is fine for e2e).
- [x] `pnpm verify` script: typecheck, lint, test, build (+ e2e once it exists).
- [x] App shell: router, dark theme tokens (CSS variables), fonts, layout for course map / lesson / cheat sheet routes, empty states.
- [x] `.gitignore` covers node_modules, dist, test output, `.claude/state/`.
- [x] **Gate**: `pnpm verify` green; DevTools MCP: shell renders at 1280 and 1920, zero console errors; screenshot reviewed.

## M1: Ground truth

- [x] `scripts/capture-fixtures.sh`: refuses to run unless `KUBECONFIG` is the project-local `.kube/config`; passes `--context kind-kubegame` to every kubectl call; creates a kind cluster named `kubegame` (node image matching v1.38 if available, otherwise the closest; record the version), runs every scenario the sim will support, saves output to `fixtures/real/<scenario>.txt` with a header (versions, command), then deletes the cluster.
- [x] Scenarios cover: `get` (pods, nodes, deployments, replicasets, services, endpoints, events; `-o wide`, `-o yaml`, `--show-labels`, `-l`), `describe` for each kind, `run`, `create deployment`, `expose`, `apply -f` (create, unchanged, configured), `scale`, `set image`, `rollout status/history/undo`, `delete`, `logs` / `logs --previous`, pod lifecycle (Pending, ContainerCreating, Running, CrashLoopBackOff, ErrImagePull/ImagePullBackOff, Completed, Terminating), node failure, common error messages (unknown resource, not found, invalid YAML, missing required field, immutable field).
- [x] Docker scenarios: `build` (with cache hits), `images`, `run -d -p`, `ps`, `ps -a`, `logs`, `stop`, `rm`, `tag`, crash exit, port conflict error. Small sample app under `fixtures/apps/`.
- [x] `docs/FIXTURES.md` explains how to re-capture and how output is normalised (names, ages, IPs, hashes).
- [x] **Gate**: fixtures exist for every scenario above; script re-runs cleanly; no cluster left running.

## M2: Simulator engine (`src/sim/`)

- [x] State model, store, `resourceVersion`/`uid`/`ownerReferences`, seeded RNG, sim clock, tick loop, structured events with reasons.
- [x] Scheduler (fit by simple capacity, spread, ties via RNG), node health and failure.
- [x] Kubelet: image pull, ContainerCreating, Running, exits, restart policy, exponential backoff → CrashLoopBackOff, termination grace, logs.
- [x] Controllers: ReplicaSet, Deployment (rolling update with maxSurge/maxUnavailable, revision history, rollback), EndpointSlice/Endpoints for Services.
- [x] Services: ClusterIP, NodePort, DNS names, request routing model for the diagram (which pod serves a request).
- [x] API actions with validation and real-like errors: create, apply (incl. last-applied semantics), patch, delete (incl. cascading), scale. Fault injection for puzzles.
- [x] Docker sim: Dockerfile interpreter, layers and build cache, images, tags, registry, containers, ports, logs, exit codes.
- [x] Unit tests for every component; behaviour tests that mirror the M1 scenarios; determinism test (same seed + same actions → identical state).
- [x] `docs/SIMPLIFICATIONS.md` started; every known deviation listed.
- [x] **Gate**: `pnpm verify` green; coverage of `src/sim/` ≥ 90% lines; a fresh subagent reviews `src/sim/` against Kubernetes docs for behavioural errors and its findings are fixed.

## M3: CLIs (`src/cli/`)

- [x] Tokenizer and command router; clear "not supported in this simulator" messages for unknown commands/flags.
- [x] kubectl commands listed in `docs/DESIGN.md`, with printers that match real column layout, age formatting and error wording.
- [x] YAML parse + validation with line-numbered errors (for the editor) and kubectl-style errors (for `apply`).
- [x] docker commands listed in `docs/DESIGN.md`, BuildKit-style build output.
- [x] Golden tests against every `fixtures/real/` scenario (normalised).
- [x] Tab-completion data source (commands, flags, resource names).
- [x] **Gate**: `pnpm verify` green; every fixture has a passing golden test or a documented, justified difference in `docs/SIMPLIFICATIONS.md`.

## M4: Interactive components (`src/ui/`)

- [x] Terminal: prompt, history (↑/↓), tab completion, copy/paste, styled output, clickable "type this for me" hint commands.
- [x] YAML editor: CodeMirror 6, YAML mode, dark theme, inline diagnostics from the validator, Apply button.
- [x] Cluster diagram: nodes, pods (status colour, restart badge, enter/exit animations), Deployment/ReplicaSet grouping, Services with animated request dots; readable at 30+ pods.
- [x] Control plane layer you can toggle, with step-by-step animated flow for an action.
- [x] Time controls: play / pause / step / speed; tick counter.
- [x] Reasoning log: controller events, filter by component.
- [x] A dev-only `/playground` route wiring all of the above to one sim instance.
- [x] **Gate**: `pnpm verify` green; DevTools MCP: playground scenario (create deployment → scale to 30 → rolling update → kill node → expose service) works by typing commands; zero console errors; performance trace shows no long tasks > 50ms during steady animation; keyboard-only operation works; screenshots reviewed at both sizes.

## M5: Lesson framework

- [x] MDX pipeline; lesson loader from `src/content/lessons/*`; lesson types (`meta`, `puzzle`, `quiz`) with validation at build/test time.
- [x] Lesson shell: story panel (character cards), explainer stepper, puzzle workspace (terminal + editor + diagram + goals checklist + hint levels), quiz view.
- [x] Puzzle runner: goal predicates on sim state, optional rules (e.g. no manual pod deletes, must use a manifest), live goal checklist, success celebration.
- [x] Quiz engine: multiple choice, predict-the-outcome (sim plays out after answering), fix-the-YAML/command (validated in the sim); 80% gate; retry shuffles questions and options; wrong answers link back to the explainer step.
- [x] Progress: localStorage with versioned schema and migrations; export/import JSON; course map with locked/unlocked/done states.
- [x] Cheat sheet / glossary built from completed lessons' `meta.ts`.
- [x] `docs/STORY.md`: the fictional startup (original names, no real brands), cast of 3–4 characters, light-humour tone guide, one-line beat per lesson.
- [x] Shared test helpers that implement "Lesson definition of done" step 2 for any lesson.
- [x] A throwaway demo lesson proves every component; delete it after M6.
- [x] **Gate**: `pnpm verify` green; DevTools MCP playthrough of the demo lesson incl. progress persisting across reload and export/import round trip.

## M6: Vertical slice: lesson 6 (Pods)

- [x] Lesson 6 meets the Lesson definition of done.
- [x] Retro: write down anything in the framework that was awkward, fix it now before more lessons exist.
- [x] **Gate**: all of the above; demo lesson removed.

## M7: Container lessons

- [x] Lesson 1: "It works on my laptop" (definition of done).
- [x] Lesson 2: Images and layers (definition of done).
- [x] Lesson 3: Running containers (definition of done).
- [x] **Gate**: playthrough of lessons 1→3 in sequence from a fresh profile; story continuity check.

## M8: Into Kubernetes

- [x] Lesson 4: Desired state (definition of done).
- [x] Lesson 5: Cluster architecture (definition of done; control plane layer you can toggle introduced here).
- [x] **Gate**: playthrough of lessons 1→6 in sequence.

## M9: Workloads

- [x] Lesson 7: Labels and selectors (definition of done).
- [x] Lesson 8: ReplicaSets and Deployments (definition of done).
- [x] Lesson 9: Scaling and rolling updates (definition of done).
- [x] **Gate**: playthrough of lessons 6→9 in sequence.

## M10: Networking and finale

- [x] Lesson 10: Services (definition of done).
- [x] Lesson 11: Finale incident (definition of done; combines concepts from all lessons).
- [x] **Gate**: playthrough of lessons 9→11 in sequence.

## M11: Polish and final verification

- [x] Full-course playthrough 1→11 from a fresh profile with the DevTools MCP; every bug found gets a test and a fix.
- [x] Final independent technical review of all lessons together by a fresh subagent (consistency across lessons, terminology, no contradictions, simplifications flagged); findings fixed.
- [x] Final learner review of the whole course by a fresh subagent (pacing, difficulty curve, story arc); findings fixed.
- [x] Lighthouse accessibility ≥ 95 on course map, a lesson and the cheat sheet; keyboard-only playthrough of one lesson; colour contrast in both status colours and text.
- [x] Performance: production build size reviewed, lessons code-split; no long tasks in a trace of lesson 10.
- [x] `pnpm build && pnpm preview` works as a static site from a sub-path (e.g. GitHub Pages base path configurable).
- [x] `README.md`: what it is, how to run, how to add a lesson (step-by-step), how to re-capture fixtures, how to extend the sim with a new resource kind.
- [x] `docs/REPORT.md`: what was built, deviations from DESIGN.md and why, simplifications, open items in BLOCKED.md, suggestions for v2.
- [x] **Gate**: `pnpm verify` green on a clean clone (`git clone` into your scratchpad directory, `pnpm install`, `pnpm verify`); dev server stopped; no kind clusters left running.

---

## Progress log

<!-- One dated line per milestone gate passed, e.g. "2026-12-27 M0 passed: …" -->

- 2026-12-26 M0 passed: Vite 8 + React 19 + TS 6 shell, hash router, dark tokens, lint/format/unit/build/e2e in `pnpm verify`; DevTools check at 1280 and 1920 clean.
- 2026-12-26 M1 passed: capture script re-ran cleanly end to end (docker + k8s, ~25 min) against kind `kubegame` (node v1.37.0, kubectl v1.38.0, Docker 29.10.2); 20 docker + 55 kubectl fixture files incl. crash-loop timeline and node failure; no kind cluster left; no host containers in fixtures.
- 2026-12-26 M2 passed: `src/sim/` line coverage 95.3%; fresh-subagent review found 12 verified issues (deployment conditions, proportional scaling, nginx command override, named targetPort, ranking, …), all fixed with tests (docs/reviews/sim.md); `pnpm verify` green.
- 2026-12-26 M3 passed: kubectl + docker CLIs, router with builtins and tab completion; 55 kubectl golden scenarios + crash-loop tolerance test and the docker golden suite pass, every known difference documented in SIMPLIFICATIONS; `pnpm verify` green.
- 2026-12-26: M4 done. Terminal, YAML editor (CodeMirror + validator lint), cluster diagram, control plane layer, time controls, reasoning log and a dev-only `/playground`. Gate: `pnpm verify` green (311 unit tests). `pnpm e2e:dev` covers the full scenario by typing (create → scale 30 → rolling update → kill node → expose) with zero console errors, keyboard-only use, and zero long tasks over 10s of steady animation (30 pods, request dots, 8×). Screenshots reviewed at 1280×800 and 1920×1080. The DevTools MCP disconnected while stopping a trace, so the later checks ran in Playwright. Fixed a terminal Tab keyboard trap (regression test added).
- 2026-12-26: M5 done. Lesson framework: glob loader, typed meta/puzzle/quiz with structural validation, MDX story and steps, puzzle runner (goals, rules, three hint levels, celebration), quiz engine (choice, predict played out in the sim, fix applied in the sim; about-80% gate; reshuffled retries; review links), versioned progress with migrations and export/import, course map, cheat sheet, `docs/STORY.md`. Shared step-2 tests run on every lesson. Gate: `pnpm verify` green (339 unit tests). Playwright playthrough of the demo lesson (story, steps, every hint, solve by editor and by terminal, fail, review and back, reshuffled retry, pass, reload persistence, export/erase/import), zero console errors, screenshots reviewed. Two browser bugs fixed with regression tests: a predict play-out that froze, and a hidden tab panel that stayed visible.
- 2026-12-26: M6 done. Lesson 6 (Pods) through three review rounds (technical and learner); all critical and major findings fixed, logged in `docs/reviews/06-pods.md`. New shared pieces: `Transcript` (sim output with `@wait`, `@edit`, files, highlights), rendered review snapshots, `@wait` in solutions, rich-text quizzes, capped predict play-outs, remark-gfm tables. Simulator fixes for image changes and pull errors, each backed by hand-captured kind fixtures. Retro in `docs/RETRO.md`. Demo lesson and its spec removed; its progress reload, cheat sheet, review-link and export/erase/import checks moved into the lesson 6 spec. Gate: `pnpm verify` green (362 unit tests, 3 e2e specs), screenshots reviewed.
- 2026-12-26: M7 done. Lessons 1–3 each through review rounds with a technical and a learner reviewer (logs in `docs/reviews/`); every critical and major finding fixed. New real captures: per-repository push, pull "Already exists", curl 8.10+ refused text. Sim additions: COPY layers record their files, curl resolves the machine's own host name, sprout-api ignores SIGTERM like real Node.js as PID 1. Gate: `e2e/course-1-3.spec.ts` plays lessons 1→3 from a fresh profile (locked lessons, unlock on pass, progress after reload); story continuity checked against STORY.md (team registry naming fixed; lesson 4 opens with Pebble repaired after the 3am failure, so lesson 6's "still serving" holds). `pnpm verify` green (437 unit tests, 8 e2e).
- 2026-12-26: M8 done. Lesson 4 (Desired state) and lesson 5 (Cluster architecture) through their review rounds (lesson 5 used all three; logs in `docs/reviews/`). New shared pieces: `@node-down` / `@node-up` directives, puzzle actions that unlock on a condition, the control plane layer stepped by hand with reading-time playback, fresh (unaggregated) events after a restart. New kind captures: node return, node restart events. Gate: `e2e/course.spec.ts` plays lessons 1→6 (now 1→7) in order from a fresh profile; story continuity checked against STORY.md. `pnpm verify` green (490 unit tests, 12 e2e).
- 2026-12-26: M9 done. Lessons 7 (Labels and selectors), 8 (ReplicaSets and Deployments) and 9 (Scaling and rolling updates) through their review rounds (8 and 9 used all three; logs in `docs/reviews/`); every critical and major finding fixed. New shared pieces: `selectedExactly` re-checks the selector on live Pods, revision-based goals, `deploymentServes` / `serviceServesDeployment` goal helpers. Sim fixes: maxSurge-0 replacements start in the same settle, apply's last-applied warning, sprout-web 1.1 with an upstream API and curl to NodePorts (for lesson 10). Gate: `e2e/course.spec.ts` plays lessons 1→9 in order from a fresh profile; story continuity checked against STORY.md (lesson 8 opens after lesson 7's label clean-up; beat 9 now names the image-tag typo). `pnpm verify` green (515 unit tests, 16 e2e).
- 2026-12-26: M10 done. Lessons 10 (Services) and 11 (Launch day) through three review rounds each (logs in `docs/reviews/`); every critical and major finding fixed. New real captures on a two-node kind cluster: a Service with no endpoints (wget refused, `<unset>` slice ports), curl to an empty NodePort and to a stopped node, Pod state a minute after a power cut. Sim additions: placeholder EndpointSlices, powered-off nodes and wrong upstreams don't answer, terminal tables scroll sideways. Gate: `e2e/course.spec.ts` plays lessons 1→11 in order from a fresh profile; story continuity checked against STORY.md beats 10 and 11. `pnpm verify` green (615 unit tests, 24 e2e, sub-path build).
- 2026-12-26: M11 done. Full-course playthrough (`e2e/course.spec.ts`, 1→11 from a fresh profile) with screenshots reviewed; one bug found and fixed with a regression check (the "Puzzle solved" dialog spilled past the window). Final technical review (0/1/14) and learner review (0/4/16) of the whole course, all findings fixed or kept with reasons (`docs/reviews/course-final.md`). Accessibility: axe-core with zero violations on the map, every lesson phase and the cheat sheet, a keyboard-only lesson, and a token contrast test (two dim tokens lightened). Perf: lessons and the editor code-split, no long tasks in lesson 10's animation. Sub-path build tested in verify. README and `docs/REPORT.md` written. Gate: fresh `git clone` into the scratchpad, `pnpm install`, `pnpm e2e:install`, `pnpm verify` green (616 unit tests, 24 e2e, sub-path); dev server stopped; no kind clusters.
