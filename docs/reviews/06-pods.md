# Review log: lesson 6 (Pods)

Reviewers are fresh subagents given only the lesson files
(`src/content/lessons/06-pods/*`, `src/content/images.ts`), a rendering of
what the learner sees (every Transcript's simulator output, the puzzle start
state, the quiz outcomes), `docs/DESIGN.md`, `docs/SIMPLIFICATIONS.md` and
the checklist from `docs/PLAN.md`.

## Round 1 (2026-12-26)

### Technical reviewer: 0 critical, 2 major, 6 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | Quiz `phase-of-backoff`: "Pending" is only certain if the container has never run. A running Pod switched to a bad image stays `Running`. | Checked on kind: phase `Running`, RESTARTS 0, Last State Completed. Prompt now says the Pod was just created and its container never started; lesson text says "because the container has never run". The sim had the same restart-count detail wrong (counted the restart at kill time): fixed, with a test. |
| 2 | major | Callout said any unknown image fails with `not found`; a misspelt Docker Hub repository really gives `pull access denied`. | Checked on kind (`ngnix:1.27`, `nosuchrepo-kubegame:1.0`), new fixture `fixtures/real/k8s/pod-bad-repo.txt` and golden scenario. The kubelet sim now uses the real wording per case. Callout rewritten; SIMPLIFICATIONS "Images" row corrected. |
| 3 | minor | `delete-bare-pod` Terminating explanation too absolute ("only", "at most 30"). | Reworded: a few seconds on a healthy node, at most the 30s grace period by default. |
| 4 | minor | Crash-loop sentence read as if `Error` and the wait were separate. | "Error for a while after each exit, then CrashLoopBackOff for the rest of the wait." |
| 5 | minor | `get pods` right after `kubectl run` showed `Pending`; real clusters show `ContainerCreating`. | Fixed in the sim (kubelet reports new pods at once); caption updated; SIMPLIFICATIONS "Kubelet status lag" row updated. |
| 6 | minor | Hint 2 says "not found"; real registries word an unknown repository differently. | Covered by the rewritten callout (Docker Hub wording for both cases). The fictional team registry is a plain registry, which answers `not found`. |
| 7 | minor | nginx:1.27 image size in Pulled events differed from the real capture. | Real sizes for 1.27 and 1.28 from the capture. |
| 8 | minor | Missing sources for `kubectl get`, the Pod API reference, and Pod termination. | Added to `meta.ts`. |

### Learner reviewer: 0 critical, 2 major, 11 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | Phase table's `Failed` row contradicts the crash example (crashy would look Failed). | Row now says "stopped for good (none will be restarted)"; text after the crash transcript says the phase stays `Running`. |
| 2 | major | The phases step does too much; two long outputs without guidance. | Added what-to-look-at guidance before the second `describe` and a pointer in the logs caption. Kept the five-phase table (the quiz names all five) and the crash loop (SIMPLIFICATIONS promises lesson 6 explains Error vs CrashLoopBackOff). Estimated time 11 minutes. |
| 3 | minor | Crash command syntax (`--`, `sh -c`, busybox) unexplained. | One sentence added. |
| 4 | minor | RESTARTS "2 (25s ago)" format unexplained. | Explained. |
| 5 | minor | Two IP addresses in `describe`. | Node line vs Pod IP explained. |
| 6 | minor | "namespace" used before the callout that explains it. | Callout moved above the line-by-line list. |
| 7 | minor | Theo's line ambiguous ("It just sits there"). | Reworded: he applied it, and sprout-api never starts. |
| 8 | minor | Quiz Q3 repeated Q1 and the puzzle (image pull). | Replaced with a predict question on the crash-looping Pod's phase (Running). |
| 9 | minor | Fix question didn't show the API error. | Error added to the prompt. |
| 10 | minor | "resource type" jargon in Q5 explanation. | "the kind of object (like `pod`)". |
| 11 | minor | Q1 "Running" explanation arguable. | Uses "containers have been created". |
| 12 | minor | Hint 1 repeated goal 1. | Hint 1 is now a nudge (logs can't help; which command shows what happened to the Pod?). |
| 13 | minor | Callout image list incomplete. | "the images this course uses, such as …". |
| – | check | Does the editor's Apply count as `kubectl apply`? Does a failed `kubectl run` trip the rule? | Apply: yes (e2e). Failed commands no longer count for either manifest rule (fixed, with a test). |

Also found while fixing: quiz prompts and options showed backticks literally
(now rendered as code, regression test), and predict play-outs took one frame
per sim second (a 5-minute scenario took 36s; now capped at about 6s, test).

## Round 2 (2026-12-26)

### Technical reviewer: 0 critical, 2 major, 9 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | "Everything after `--` replaces the image's own command" is wrong: without `--command` they become `args` (replace CMD, not ENTRYPOINT). | Now "handed to the container as its arguments; for busybox that means run this shell command instead". |
| 2 | major | Callout said a missing Docker Hub repository gives `pull access denied`, but the puzzle's misspelt repository shows `not found`. | Callout no longer names specific messages: "the exact error message depends on the registry". The fictional team registry behaves like a plain registry (SIMPLIFICATIONS "Images"). |
| 3 | minor | describe's `Status` shows `Terminating` during deletion, not the phase. | "except while the Pod is being deleted" in the lesson and the glossary term. |
| 4 | minor | RESTARTS "(Xs ago)" is when the container last stopped, not the restart. | Reworded. |
| 5 | minor | Short waits never show CrashLoopBackOff. | "once the waits get long, CrashLoopBackOff". |
| 6 | minor | describe sorts events by last occurrence. | "roughly oldest first". |
| 7 | minor | Not all objects are namespaced. | "Most objects, Pods included, live in a namespace". |
| 8 | nit | 5-minute caps are defaults. | "by default" in the glossary terms. |
| 9 | nit | nginx:1.27 digest differs from the real one. | Real digests for 1.27 and 1.28. |
| 10 | minor | Sources for namespaces and container restarts. | Added. |
| 11 | check | `kubectl delete hello` error wording. | Checked on kind: `error: the server doesn't have a resource type "hello"`, same as the sim. |

### Learner reviewer: 0 critical, 2 major, 9 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | Too long for about 10 minutes. | Trimmed: phase table down to Pending and Running plus one sentence for the rest; crash loop down to one transcript and three sentences; "Changing a Pod" shortened; long outputs get highlighted lines (new `highlight` prop on Transcript). |
| 2 | major | The phases step does too much. | Same trims. Kept phase vs container state vs STATUS (core objective, two quiz questions). |
| 3 | minor | Callout too detailed. | Shortened (see technical #2). |
| 4 | minor | Transcripts re-create the same Pod. | Step 2 says each example starts from a fresh cluster. |
| 5 | minor | `(x3 over 39s)` unexplained. | Explained. |
| 6 | minor | Dotted/indexed paths and YAML nesting unexplained. | One sentence before the line-by-line list. |
| 7 | minor | "core API", "reachable" from where, "grace period". | Reworded all three. |
| 8 | minor | READY definition circular. | "up and ready to work, out of its total". |
| 9 | minor | Goal labels give away hints 1–2. | Kept the command in the goal (the goal checks for it, so hiding it would frustrate); hint 1 now points at the Warning events instead. |
| 10 | minor | Brief doesn't say what success looks like in the logs. | Brief: "check in the app's logs that it's listening on port 8080". |
| 11 | minor | Q1 and Q3 test the same idea; Q5 hides the error. | Q5 shows the error. Kept Q1 and Q3: phase vs container state is the lesson's core objective, and they test its two different cases (never started → Pending; restarting → Running). |

The review rendering is now a committed file snapshot,
`src/content/lessons/__rendered__/06-pods.txt`, produced by the lesson tests.

## Round 3 (final)

### Technical reviewer: 0 critical, 1 major, 8 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | No "Simplified" callout for container commands, though the lesson passes one after `--` (SIMPLIFICATIONS "Container processes"). | Callout after the crashy example: only a few shell commands are understood; an unknown one keeps running quietly, where a real container would fail to start. |
| 2 | minor | Error vs CrashLoopBackOff timing differs between versions (fixture from a v1.37 server). | Wording no longer depends on timing: right after an exit STATUS *can* show `Error`; while the kubelet waits it shows `CrashLoopBackOff`. Both are true on every version. No v1.38 kind node image is available locally to check further. |
| 3 | minor | Pending explanation in crash-phase too narrow. | "still getting its containers set up, such as waiting for a node or an image". |
| 4 | minor | Labels can change on a Pod too. | "one of the few fields in a Pod's `spec` you can change". |
| 5 | minor | ImagePullBackOff cap is compiled in, not a default. | Dropped "by default" there; kept it for CrashLoopBackOff. |
| 6 | minor | Images callout implies any nginx tag works. | Names tags (`nginx:1.27`, `busybox:1.37`) and says "images and tags". |
| 7 | minor | Event term mixes a reason with a message. | Reasons `Scheduled` and `Failed`, each explained. |
| 8 | minor | containerPort reachability needs the app to listen on all addresses. | Added "as long as the app listens on all addresses (most do)". |
| 9 | minor | No explanation yet of the worker-only cluster. | Deferred to lesson 5 (M7), which owns that callout; lesson 6's prerequisite becomes lesson 5 then (DECISIONS). Nothing in lesson 6 is false meanwhile. |

### Learner reviewer: 0 critical, 2 major, 12 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | Step 3 overloaded. | DESIGN caps lessons at 4 steps, so instead of splitting, the crash-loop example and `logs --previous` moved into step 2 next to `logs`. Step 3 is now image pull failure plus phase/state/STATUS, comparing both examples. |
| 2 | major | "kubelet restarts containers" vs "nobody replaces a deleted Pod" seems contradictory. | New sentence after the crash example (restarting a container inside the same Pod is not replacing a Pod), and the delete quiz's "new" explanation says the same. |
| 3 | minor | Show `Error` before CrashLoopBackOff. | Crashy transcript now shows `get pods` after 5s (`Error`) and after 4m50s (`CrashLoopBackOff`). |
| 4 | minor | `7s (x3 over 39s)` half explained. | Fully explained (count, first, most recent). |
| 5 | minor | `nginx` short for `docker.io/library/nginx`. | One-sentence aside in step 2. |
| 6 | minor | Link `--` to `docker run`; explain `sh -c`. | Both explained (args replace CMD; busybox has no entrypoint). |
| 7 | minor | Why `--previous` is needed. | Plain `logs` shows the current container, which may have just started or not be running. |
| 8 | minor | IP highlight hit the `IPs:` list line. | Highlight now matches the top-level `IP:` line only. |
| 9 | minor | `key: value` unexplained; fix-missing-image prompt vague. | Sentence added; prompt says to add the missing line to the container. |
| 10 | minor | No example of `configured`. | New transcript directive `@edit <file> <old> -> <new>` (tested); the "Changing a Pod" section shows apply → edit → `configured` → RESTARTS 1. |
| 11 | minor | "exists only inside the cluster" unclear. | "isn't written down anywhere except in the cluster". |
| 12 | minor | "registries" plural. | Callout says the simulator's registries, and that each words the error differently. |
| 13 | minor | "applied" in the story is jargon before it's taught. | "sent it to the cluster". |
| 14 | minor | kubectl never introduced. | Step 2 opens with what kubectl is. |

All critical and major findings across three rounds are fixed. Nothing goes to BLOCKED.md.
