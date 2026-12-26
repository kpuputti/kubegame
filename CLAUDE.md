# kubegame

Interactive, gamified Kubernetes course with an in-browser simulated cluster.
Read `docs/DESIGN.md` (what to build, owner decisions) and `docs/PLAN.md`
(milestones, the source of truth for progress) before doing anything.

## Running unattended

This project is built by an unattended session. The owner is away.

- **Never ask the owner anything.** No AskUserQuestion, no "should I…?".
  When a decision is needed, pick the option that best fits
  `docs/DESIGN.md`, record it in `docs/DECISIONS.md` (one line: decision +
  reason), and continue.
- `docs/DESIGN.md` decisions are fixed. Do not change scope, stack or look.
- Work through `docs/PLAN.md` in order. Tick a checkbox (`- [x]`) only when
  the item is done **and verified**. Add a dated line to the Progress log at
  the end of each milestone.
- Permissions run in `dontAsk` mode: anything not allowlisted is denied
  silently. If a command is denied, use an allowed alternative; do not loop
  on retries. Never try to change permission settings or hooks.
- If genuinely blocked on an item, write it to `docs/BLOCKED.md` (what,
  why, what you tried), and move on to the next item that doesn't depend on
  it. Only if nothing at all can proceed, add a line `STATUS: STOP` to
  `docs/BLOCKED.md` and end the session.
- A Stop hook keeps the session going while `docs/PLAN.md` has unchecked
  items. Do not end your turn to "report progress"; keep working.
- **Real clusters are off limits.** kubectl and kind may only touch the
  game's own local kind cluster: cluster name `kubegame`, context
  `kind-kubegame`. `KUBECONFIG` is already set to the gitignored
  project-local `.kube/config`; never set, unset or override it, never pass
  `--kubeconfig`, `--context` (other than `kind-kubegame`), `--server` or
  `--cluster`, and never read `~/.kube`. Always pass `--name kubegame` to
  kind. A guard hook blocks violations; don't work around it. Scripts
  (e.g. `scripts/capture-fixtures.sh`) follow the same rules and should
  pass `--context kind-kubegame` explicitly to every kubectl call.
- Never install system software (`brew`, `sudo`, global npm installs), never
  `git push`, never create PRs, never touch files outside this repo except
  your scratchpad.

## Git

- Work on branch `kpuputti/v1`.
- Commit after every verified step (small commits, clear messages). Run
  `pnpm verify` before each commit; never commit a red build.
- Don't commit secrets, `node_modules`, build output, or `.claude/state/`.

## Verification (every milestone)

`pnpm verify` = typecheck + lint + unit tests + build (+ e2e once it
exists). It must pass before any checkbox is ticked.

### UI: Chrome Canary DevTools MCP

The `chrome-devtools` MCP drives Chrome Canary (isolated profile, so
localStorage starts empty each time the MCP launches the browser).

- Start the dev server in the background: `pnpm dev --port 5173
  --strictPort`. Reuse it; stop it by PID when done.
- Loop for every UI change: `navigate_page` → `take_snapshot` (find
  elements by accessibility tree) → interact with `click` / `fill` /
  `type_text` / `press_key` → `take_screenshot` and actually look at it →
  `list_console_messages` (must have zero errors and zero React warnings) →
  `list_network_requests` (no failed requests).
- Check layouts at 1280×800 and 1920×1080 (`resize_page`). Narrower than
  1280 should still not break, but isn't polished.
- For animation-heavy views (30+ pods, request dots), record a
  `performance_start_trace` / `performance_stop_trace` and fix long tasks or
  dropped frames.
- Every bug found in the browser gets a regression test (Vitest or
  Playwright) before or with its fix.
- Only one agent at a time may use the DevTools MCP (one shared browser).
  Do browser work in the main session, not in parallel subagents.

### Content accuracy

Correctness of the teaching content matters more than anything else.

- Target versions: Kubernetes v1.38 (local kubectl client), Docker Engine
  29.x. Sources: kubernetes.io/docs, docs.docker.com, the OCI specs. Every
  lesson's `meta.ts` lists the URLs that back its claims.
- Real ground truth: `fixtures/real/` holds output captured from a real
  kind cluster and real Docker (milestone M1). Simulator output is golden
  tested against it. When unsure how Kubernetes behaves, run it on a kind
  cluster (`kind create cluster --name kubegame`) and look; delete the
  cluster when done.
- Every simplification goes in `docs/SIMPLIFICATIONS.md`, and gets a
  "Simplified" callout in the lesson if a learner could notice. A
  simplification must never state something false about real Kubernetes.
- Per-lesson review (see PLAN.md "Lesson definition of done"): independent
  reviewer subagents with fresh context check every claim, quiz answer,
  explanation, hint and command against official docs. Give reviewers the
  files and this checklist, never your own conclusions. Fix every critical
  and major finding, then re-review. Log each round in
  `docs/reviews/<lesson>.md`.
- Lesson text is original writing; don't copy docs prose.

## Code conventions

- TypeScript strict; no `any` without a comment explaining why.
- `src/sim/` is pure: no React, no DOM, no `Date.now()`, no `Math.random()`.
  All randomness from the seeded RNG in sim state.
- Lessons only configure shared components. If a lesson needs new
  behaviour, add it to the shared component or the sim, with tests.
- Prefer small files with one job. Keep the extension points listed in
  `docs/DESIGN.md` working.
