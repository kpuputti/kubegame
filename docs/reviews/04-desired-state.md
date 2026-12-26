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
