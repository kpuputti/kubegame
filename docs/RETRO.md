# Retrospectives

## M6: after the first real lesson (lesson 6, Pods)

What was awkward in the lesson framework while building lesson 6, and what
was done about it before more lessons exist.

| Awkward | Fix |
| --- | --- |
| Explainers could only show commands, not their output. Hand-written output would drift from the simulator and from real kubectl. | `<Transcript lines files highlight caption />` runs the lines on a fresh seeded cluster and shows the sim's own output (`@wait N` lets time pass, `files` provides manifests, `highlight` marks the lines that matter in long output). |
| Reviewers need to see what the learner sees, but outputs only exist at runtime. An ad-hoc script rendered them. | `renderForReview` writes `src/content/lessons/__rendered__/<id>.txt` as a file snapshot in the lesson tests: reviewers read it, and any change to what a lesson shows appears in the diff. |
| A reference solution couldn't wait for the cluster (e.g. read logs once a Pod runs). | `@wait N` lines in solutions (`runLines`). |
| `useAManifest` treated `kubectl delete` and failed commands as imperative changes, so delete-and-re-apply broke the rule. | Deletes and failed commands no longer count. |
| Quiz prompts, options and explanations showed backticks literally. | Rendered with `RichText` like briefs and hints (regression test). |
| Predict play-outs ran one frame per sim second; a 5-minute scenario took 36 seconds. | Capped at about 6 seconds; the label says "5 minutes pass". |
| MDX had no tables. | remark-gfm. |
| The explainer's `pre` styling leaked into components (every transcript line got its own box). | Prose styles apply only to Markdown code blocks (`pre:not([class])`). |
| Pebble's lines doubled the `pebble:` prefix. | Validator rejects it. |
| e2e: editing a wrapped CodeMirror line with arrow keys was unreliable, and every spec repeated the same helpers. | `e2e/helpers.ts`: `replaceEditorText`, `typeCommand`, `answerChoice`, `answerPredict`, `playQuiz`, `openLessonAt`, `collectErrors` (now also fails on console warnings). |
| Showing an edit-then-apply flow (`configured`) needed hand-written output. | `@edit <file> <old> -> <new>` in Transcript lines changes the file and shows a note. |
| Lesson-specific images had no home. | `src/content/images.ts` holds Sproutwise's images on the fictional `registry.sproutwise.example`. |
| The real-world check needed behaviour the M1 capture didn't have. | Hand-captured fixtures, documented in `docs/FIXTURES.md`, replayed by the golden tests. |

Simulator gaps found through the lesson and fixed (each with tests and a
real capture): changing a Pod's image now restarts the container and resets
the pull back-off; a misspelt Docker Hub repository gives `pull access
denied`; a newly scheduled Pod shows `ContainerCreating` at once; Container
ID, Image ID and RESTARTS behave as on a real cluster during an image change.

Process notes for the next lessons:

- Write the lesson against `__rendered__/<id>.txt`: read it before sending
  the lesson to review.
- Give reviewers the rendered snapshot along with the lesson files.
- Long outputs (`describe`) always get `highlight` and a sentence on what to
  look at.
- Budget the length: about 1,000 words of prose for a 10-minute lesson.
- DESIGN allows at most 4 explainer steps (the validator enforces it): plan
  the split before writing, not during review.
- Every lesson that passes a container command needs the "Container
  processes" Simplified callout.
