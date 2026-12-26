# Review log: lesson 4, Desired state

Reviewers get the lesson files, the rendered snapshot
(`src/content/lessons/__rendered__/04-desired-state.txt`), the course images
(`src/content/images.ts`), DESIGN, SIMPLIFICATIONS and STORY (plus lessons
1–3 for the learner) and the checklist, never the author's conclusions.

Real-world check: the apply, get, delete and node-failure output come from
the golden-tested Kubernetes simulator. The node-failure timeline (NotReady
after 50 s, `Running 1/1` kept on the dead node's Pod, replacement after the
300 s toleration, the old Pod left `Terminating`) matches
`fixtures/real/k8s/node-failure.txt`.

## Round 1

### Technical reviewer: 0 critical, 3 major, 9 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | The text says the Deployment creates and replaces Pods; the ReplicaSet controller does. | Wording now says "a controller" or "a replacement is created"; a paragraph in the heal step names the ReplicaSet (the middle part of each Pod name) and points to lesson 8. Quiz explanations reworded. "looks after at least one kind of object". |
| 2 | major | The image change in the puzzle starts an unexplained rollout; the heal goal can pass without a real test. | Puzzle starts with 1.1 running, so only `replicas` changes (DECISIONS). The loop step says changing the image swaps Pods (lesson 9). Heal goal kept as "any delete after your first apply" (every Pod is the Deployment's; DECISIONS). |
| 3 | major | "Terminating until node-2 is back" leaves out deleting the node or force-deleting. | "…until `node-2` comes back and confirms it stopped, or until someone removes `node-2` from the cluster." Force-delete page added to sources. |
| 4 | minor | Quiz "20 seconds later" ambiguous. | "20 seconds after the delete command finishes". |
| 5 | minor | "Each object" has spec and status. | "Most objects"; glossary says "an object's". |
| 6 | minor | Pod is "a wrapper around a container". | "one or more containers (here, one)". |
| 7 | minor | "nothing started it again" ignores lesson 3's restart policy. | "A restart policy could have restarted the containers on Pebble, but when Pebble itself died, no other machine knew…"; quiz explanation likewise. |
| 8 | minor | 30 s vs lesson 3's 10 s. | "Kubernetes waits 30 seconds by default before doing that (Docker waited 10)." |
| 9 | minor | No mention that real clusters list control-plane nodes. | "(A real cluster also has machines that run Kubernetes itself; lesson 5 tours them.)" |
| 10 | minor | Node-status page states the 50 s default. | Added to sources. |
| 11 | minor | YAML is more than `key: value` lines. | "…and `-` starts an item in a list". |
| 12 | minor | "small programs" vs one controller-manager process. | "small loops… (most of them run together inside one program, lesson 5)". |

### Learner reviewer: 0 critical, 2 major, 13 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | Step 1 introduces kubectl, Deployment and Pod after the transcript that uses them, and too many words at once. | Split into "Steps or a description" (imperative, declarative, thermostat) and "Your first description", which explains node, kubectl and Pod before the transcript. |
| 2 | major | The image change replaces every Pod, untaught. | See technical 2. |
| 3 | minor | "node" undefined. | "Kubernetes calls each machine a **node**." |
| 4 | minor | "object" undefined. | "It describes one **object**: something the cluster keeps a record of." |
| 5 | minor | spec/status confusing in the manifest. | "You write it in your manifest… The cluster fills that in itself, so it's not in your file… The second, indented `spec:` belongs to the template." |
| 6 | minor | "default namespace" unexplained. | Short aside in the heal step. |
| 7 | minor | ContainerCreating and extra columns unexplained. | "`ContainerCreating`: still starting"; "You can ignore the other columns for now"; "`-o wide` adds more columns. The one that matters here is `NODE`". |
| 8 | minor | 30 s vs 10 s. | See technical 8. |
| 9 | minor | The AGE point makes the learner do sums. | "The new Pod's `AGE` is 29s, about as long as the delete took". |
| 10 | minor | Quiz "20 seconds later". | See technical 4. |
| 11 | minor | No live view of the loop healing. | Second ClusterView in the heal step: node-2 has been down almost six minutes; pressing play shows its Pod replaced. |
| 12 | minor | Cheat sheet lacks `kubectl get pods` and `kubectl delete pod`. | Added to `commands`. |
| 13 | minor | "copy one of their names" doesn't say how. | Hint 2: "type `kubectl delete pod sprout-api-` and press Tab". |
| 14 | minor | Story timeline (uptime 2 days vs "drove in at seven"). | "uptime 5 hours"; Theo: "at seven this morning". |
| 15 | minor | Notes for lesson 8 (self-healing already shown; ReplicaSet shortcut). | Recorded in DECISIONS for lesson 8. |

## Round 2 (2026-12-26)

### Technical reviewer: 0 critical, 2 major, 6 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | Glossary and step 1 imply imperative commands are never reconciled; objects from `kubectl create`/`scale` are. | Glossary: "Each command does one thing, once." Step 1 aside: kubectl has imperative commands too; the cluster keeps what they set up true, but the description lives only in the cluster. |
| 2 | major | ReplicaSet name given as the hash only. | Callout: "named like the start of each Pod's name: `sprout-api-869c5749bf`". |
| 3 | minor | Terminating exits omit force-delete. | "(or force-deletes the Pod)"; SIMPLIFICATIONS row likewise. |
| 4 | minor | 30 s grace, Docker 10 s, surge during delete unsourced. | Pod termination, ReplicaSet and docker stop pages added to sources. |
| 5 | minor | Cheat sheet `kubectl delete pod` overpromises. | "If a Deployment owns it, a replacement is created." |
| 6 | minor | Tab only completes the shared prefix. | Hint 2: "press Tab to see the names, then type the end of one". |
| 7 | minor | SIMPLIFICATIONS: v1.37 → v1.38; eviction callout column. | Fixed; eviction row callout "No". Cluster shape stays with lesson 5, which tours it. |
| 8 | minor | Namespace aside fine. | No change. |

### Learner reviewer: 0 critical, 1 major, 15 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | Heal step too dense; the main point is buried. | Delete paragraph cut to the main point plus two sentences on the 30 s wait; ReplicaSet moved to a "Who makes the replacement" note callout; Docker comparison dropped. |
| 2 | minor | "Cluster" never defined. | Defined at first use. |
| 3 | minor | `kubectl get` not introduced. | One sentence in "Your first description". |
| 4 | minor | Where `sprout-api` comes from. | `name:` bullet added ("read four lines"). |
| 5 | minor | Ready not explained. | Pod `READY 1/1` vs Deployment `READY 3/3` sentence. |
| 6 | minor | Pod names look random. | "Deployment's name plus generated letters". |
| 7 | minor | ReplicaSet name. | See technical 2. |
| 8 | minor | 5 vs 6 minutes. | Counted from the power cut: "so about 6 minutes after the power cut"; live view "starting a few seconds before the replacement". |
| 9 | minor | "No other machine knew" implies other machines. | "there was no other machine to run them, and nothing that knew what should be running". |
| 10 | minor | 3am power cut not told in this lesson. | Pebble: "power supply failed 03:12. replaced 07:20"; Theo: "Pebble died at three this morning." (03:12 matches lesson 3's win line.) |
| 11 | minor | Theo takes credit for the delete. | "You deleted one… Nobody typed a thing." |
| 12 | minor | Heal goal doesn't say order matters. | "After asking for 3, you deleted a sprout-api Pod…". |
| 13 | minor | Two noisy parentheticals. | Lesson 5 note dropped; "(The second `spec:` further down describes each Pod; ignore it for now.)" |
| 14 | minor | Image-change note may scare off fix-four. | "Changing the image works the same way for you: edit the `image:` line and apply." |
| 15 | minor | Cheat sheet overpromise. | See technical 5. |
| 16 | minor | Longer than 10 minutes. | `minutes: 14`. |

Majors were found in round 2, so round 3 runs.

## Round 3 (2026-12-26)

### Technical reviewer: 0 critical, 0 major, 5 minor, 2 nits

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | minor | Replacement Pod `AGE` 29s, not 30s: the sim's ReplicaSet reacted one tick after the delete began. | Sim fix: `kubectl delete` settles controllers before it waits, so the replacement is created at once. Regression test `src/cli/kubectl/commands/delete.test.ts`. Lesson says 30s. |
| 2 | minor | Heal goal passes if the delete came before asking for 3. | Label: "After applying, you deleted a sprout-api Pod…" (history holds no per-command state, so the check stays on the first apply). |
| 3 | minor | "after 50 seconds" stated as exact. | "about 50 seconds"; quiz: "has marked (or is about to mark)". |
| 4 | minor | Ways out of Terminating read as a complete list. | "…until `node-2` comes back and confirms it stopped. (There are other ways to clear it, such as removing `node-2` from the cluster.)" |
| 5 | minor | "If a Deployment owns it". | "If a Deployment manages it". |
| 6 | nit | "generated letters" (digits too). | "generated characters". |
| 7 | nit | "A real cluster also has…". | "usually also has". |

### Learner reviewer: 0 critical, 3 major, 10 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | `kubectl scale` aside comes before kubectl and the loop. | Moved to an "Imperative kubectl" note callout at the end of the loop step; puzzle brief says "Change the description in the editor". |
| 2 | major | Manifest step overloaded; "object" used before defined. | "A few words"; `kubectl get` sentence no longer says "object"; Pod naming moved to the heal step; Pod vs Deployment `READY` moved next to spec/status. |
| 3 | major | Heal step too long. | Namespace aside cut; Terminating sentence shortened (see technical 4); AGE spelled out. `minutes: 12`. |
| 4 | minor | AGE arithmetic. | "`AGE` is 30s while the others show 50s: it appeared just as the delete began." |
| 5 | minor | "lived only in your head and on Pebble". | "lived only in your head; the containers lived on Pebble". |
| 6 | minor | spec/status side by side. | "3 from the spec, 0 from the status". |
| 7 | minor | Delete looks like a frozen terminal. | Hint 2: "The delete takes about 30 seconds." |
| 8 | minor | Heal check looser than label. | See technical 2. |
| 9 | minor | Image change in a parenthetical. | Own sentence: "To run a different version, edit the `image:` tag and apply." |
| 10 | minor | Q4's correct option gives a reason. | Not changed: all three options carry a short reason, so it doesn't stand out. |
| 11 | minor | Q3 explanation points at "a Pod created by hand". | "a Pod that has no Deployment looking after it (lesson 6)". |
| 12 | minor | STORY.md beats 6 and 8 overlap this lesson. | Beat 6: "first Pod manifest"; beat 8: find the ReplicaSet that did lesson 4's healing and how a Deployment owns it. |
| 13 | minor | Kit's hook leaves out spare machines. | "Write down what you want, give a loop several machines, and let it keep checking…". |

All critical and major findings are fixed after three rounds. Lesson 4 meets the definition of done.
