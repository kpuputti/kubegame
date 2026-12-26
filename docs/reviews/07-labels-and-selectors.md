# Review log: lesson 7, Labels and selectors

Reviewers get the lesson files, the rendered snapshot
(`src/content/lessons/__rendered__/07-labels-and-selectors.txt`), DESIGN,
SIMPLIFICATIONS and STORY (plus lessons 1–6 for the learner) and the
checklist, never the author's conclusions.

Real-world check: relabelling a Deployment's Pod (release, replacement,
adoption back, newest Pod deleted) is golden-tested against
`fixtures/real/k8s/relabel.txt`; `kubectl label` and `get -l` against
`label.txt`. Edge cases raised in round 1 (removing a missing label, invalid
values, malformed and repeated-key selectors, `--labels` replacing `run=`)
were run on kind: `fixtures/real/notes/labels-and-owners.txt`, with
regression tests in `src/cli/kubectl/commands/label.test.ts`.

## Round 1 (2026-12-26)

### Technical reviewer: 0 critical, 2 major, 11 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | "debugging … without taking it out of service" says the opposite of what relabelling does. | "the misbehaving Pod leaves the group but keeps running, so you can look at it while a fresh replacement does its work." |
| 2 | major | The puzzle rule rejects a label-only `kubectl apply` (and dry runs), contradicting "any valid path wins". | Rule judged by outcome: no Pod created or deleted (dry runs ignored), and every Pod keeps its image. Tests in `07-labels-and-selectors/puzzle.test.ts`. The change step now says labels can be changed in a manifest and re-applied. |
| 3 | minor | `selectedExactly` re-evaluates old selectors on the current state, so an early wrong listing ticks later. | History records now keep each command's output; the goal checks the NAME column the command actually printed. Test in `goals.test.ts`. |
| 4 | minor | Only `kubectl get pods …` with the type third is recognised. | Flags may come anywhere (`kubectl get -l … pods -o wide`). |
| 5 | minor | Removing a missing label printed `not unlabeled`. | Checked on kind: `label "nope" not found.` then `pod/t not labeled`, exit 0. Sim fixed. Removal with `--overwrite` prints `unlabeled` on kind too (no change). |
| 6 | minor | The terminal accepts unquoted `!tier` and `( )`, which a real shell rejects. | SIMPLIFICATIONS "Terminal shell" row and a Simplified callout next to the quoting advice. |
| 7 | minor | Quoting rule ("spaces, brackets or `!`") contradicts the unquoted `tier!=frontend` examples. | "when it has spaces or brackets, or starts with `!`". |
| 8 | minor | Selector/template mismatch is rejected by the API, not created. | "(The API server refuses a Deployment whose selector doesn't match its template's labels.)" |
| 9 | minor | `fix-overwrite` explanation imprecise. | "Without `--overwrite`, kubectl label won't replace a value a label already has…" |
| 10 | minor | Repeated key `app=a,app=b` may be rejected. | Checked on kind: accepted, `No resources found`. Explanation kept. |
| 11 | minor | Invalid label values and malformed selectors have different real wording. | Checked on kind. kubectl's own `error: invalid label value: …` is now in the sim; bad selectors fail with the API server's `Error from server (BadRequest): Unable to find …` (and the real reason for `in` without brackets). Empty `in ()` is accepted on kind as in the sim. SIMPLIFICATIONS row for the remaining wording. |
| 12 | minor | `--labels` replacing `run=` not backed by a fixture. | Checked on kind (`t2` has only `app=x`). |
| 13 | minor | "The prefix is a DNS name" imprecise. | "a lowercase domain name". |

### Learner reviewer: 0 critical, 4 major, 12 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | `in-or-comma` has two defensible answers (`-l app` also lists both). | Prompt names a third Pod (`app=sprout-docs`) and asks for "web-1 and api-1, and nothing else". |
| 2 | major | Debugging-trick sentence contradicts the Service sentence. | See technical 1. |
| 3 | major | The Deployment's selector and template labels are never shown; `matchLabels` not tied to `-l`. | New step "How a Deployment finds its Pods" shows the manifest and says `matchLabels` is a selector written as a map (`app: sprout-api` = `-l app=sprout-api`). |
| 4 | major | Step 3 too dense. | Split into "Change labels" and "How a Deployment finds its Pods"; selector immutability dropped (lesson 9 territory). |
| 5 | minor | Quoting rule vs examples. | See technical 7. |
| 6 | minor | "Missing keys don't make a selector fail" overgeneralises. | Explanation now contrasts `!=` with `=` and a bare key. |
| 7 | minor | "Keys without a prefix are yours" vs `run` and `pod-template-hash`. | "meant for you (a few older ones, like `run`, are added by Kubernetes tools anyway)". |
| 8 | minor | "Two more things show in the LABELS column" heading mismatched. | Removed with the split. |
| 9 | minor | ReplicaSet selector includes `pod-template-hash` but the lesson never says so. | One sentence in the new step. |
| 10 | minor | "(the Pod no longer lists the ReplicaSet as its owner)" is unverifiable jargon. | Dropped; owners are lesson 8. |
| 11 | minor | Label-syntax bullets too detailed, "DNS name" untaught. | Two shorter bullets. |
| 12 | minor | Hint 1 suggests one describe shows every image. | "check all five (plain `kubectl describe pods` shows them all at once)". |
| 13 | minor | Early selector ticks the goal later. | See technical 3. |
| 14 | minor | Theo's line says "sprout-web copies" though two Pods run the API. | "some website and API copies". |
| 15 | minor | Rosa running kubectl is out of character. | "Theo showed me the Pod list, and it's a wall of names." |
| 16 | minor | Name vs label, `key-` and `metadata.labels` untested. | New question `remove-label` (`run-` vs `run=` vs `kubectl delete label`). |

Majors were found, so round 2 runs.

## Round 2 (2026-12-26)

Fresh reviewers, same inputs and checklist.

### Technical reviewer: 0 critical, 0 major, 9 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | minor | The 63-character limit applies to the name part of a key, not the prefix. | "A value, and the part of a key after any prefix, is at most 63 characters." |
| 2 | minor | `app.kubernetes.io/` keys sit under a reserved prefix but anyone may use them. | Said so. |
| 3 | minor | `pod-template-hash` is another unprefixed key Kubernetes adds. | Listed next to `run`. |
| 4 | minor | The ReplicaSet gets the hash label in its Pod template from the Deployment; "the Deployment adds it to every Pod" is loose. | "The Deployment creates a ReplicaSet… and puts one more label in the ReplicaSet's Pod template". |
| 5 | minor | Should say a hand-made `app=sprout-api` Pod isn't counted. | One sentence, pointing to lesson 8. |
| 6 | minor | Unquoted `!tier` / `(a,b)` don't always fail in a shell. | "usually fails… or does something unexpected". |
| 7 | minor | The puzzle's selector goal counts a selector that matched only because labels were still wrong. | `selectedExactly` also re-evaluates the selector on the current Pods; test in `goals.test.ts`. |
| 8 | minor | `-o name` and `--no-headers` listings don't count. | Handled; tests. |
| 9 | minor | `kubectl apply` over a `kubectl run` Pod prints a warning on a real cluster. | Checked on kind (`fixtures/real/notes/labels-and-owners.txt`); the sim prints the same warning; test in `label.test.ts`. |

### Learner reviewer: 0 critical, 0 major, 16 minor

All wording fixes applied: "a jumble of names"; frontend/backend glossed; Term
text lower-case; the select transcript starts with `--show-labels` ("Here are
four Pods, and three selectors run against them"); "labels matter only to
selectors that look for them"; one sentence on what `template` is;
`matchLabels` as "`key: value` lines"; "count as its own" dropped; where the
hash sits in a Pod name; "to get back to three: four Pods in all"; the
`release` prompt says "a selector `app=sprout-api`"; the brief says "check
what image each Pod really runs". The rest repeated technical findings 3–5.

No critical or major findings: lesson 7 is done.
