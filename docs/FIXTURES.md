# Real-output fixtures

`fixtures/real/` holds output captured from a real kind cluster and a real
Docker Engine. The simulator's printers are golden-tested against it, so
when the sim and real tools disagree, the fixture wins.

## Layout

```
fixtures/
  apps/hello/        sample Node.js app used for docker build/run scenarios
  apps/crasher/      image whose container exits with code 3
  manifests/         YAML used by the kubectl scenarios (incl. errors/)
  real/k8s/*.txt     one file per kubectl scenario
  real/docker/*.txt  one file per docker scenario
```

Each fixture file starts with a header (scenario, kubectl/server/kind/docker
versions, capture time), then one block per command:

```
$ kubectl get pods            <- the command as a learner would type it
NAME   READY   STATUS ...     <- combined stdout + stderr
[exit 0]                      <- exit code
```

Arguments with spaces or shell characters are shown in single quotes, so
the command line can be pasted into a shell (or the simulator's terminal)
as is. Lines starting with `# ` after a block are notes (e.g. what `curl`
returned).

## Re-capturing

```sh
scripts/capture-fixtures.sh          # docker, then k8s
scripts/capture-fixtures.sh docker   # ~1 minute
scripts/capture-fixtures.sh k8s      # ~15 minutes (waits out a real 5-minute pod eviction)
```

The script:

- refuses to run unless `KUBECONFIG` is the project-local `.kube/config`;
- passes `--context kind-kubegame` to every kubectl call;
- creates the kind cluster `kubegame` (1 control plane + 2 workers, config in
  `fixtures/manifests/kind-cluster.yaml`) and deletes it on exit, even on
  failure;
- only creates docker containers and images prefixed `kgfx-` and removes them
  at the end. `docker ps` / `docker images` output is filtered to those rows
  (plus the pulled base images) so nothing else on the host ends up in the
  repo. Column widths in those two tables can still reflect filtered-out
  rows, so golden tests compare those tables cell by cell.

Versions used for the current fixtures: kubectl v1.38.0, kind v0.33.0,
node image `kindest/node:v1.37.0` (no v1.38 kind node image existed when
captured; kubectl v1.38 against a v1.37 server is within the supported
version skew), Docker Engine 29.10.2 (BuildKit, containerd image store).

## Hand-captured fixtures

A lesson's real-world check sometimes needs behaviour the script doesn't
capture. Those fixtures are captured by hand on the same kind cluster
(`kind create cluster --name kubegame --image kindest/node:v1.37.0`, one
node; every kubectl call with `--context kind-kubegame`), written in the
same block format with a header saying they were captured by hand and what
they show, and replayed in `playStory` like the others. Differences that
come from the one-node cluster (node names, which images were already
pulled, event order) go in `kubectlKnownDifferences.ts`.

- `pod-image-change.txt` (lesson 6): fixing the image of a Pod in pull
  back-off, and changing the image of a running Pod.
- `pod-bad-repo.txt` (lesson 6): a misspelt Docker Hub repository
  (`pull access denied`).
- `service-no-endpoints-connect.txt` (lesson 10): `wget` from a Pod to a
  Service with no endpoints (`Connection refused`), and the empty
  EndpointSlice (`<unset>` ports and endpoints).

`fixtures/real/notes/` holds hand captures that aren't replayed by the
golden tests (they need several nodes or a stopped node), kept as the
evidence for a lesson's claims:

- `node-return.txt`, `node-return-events.txt` (lesson 5 and `src/sim/faults.ts`):
  a powered-off node coming back, and its events.
- `labels-and-owners.txt` (lessons 7 and 8): `kubectl label` edge cases,
  selector parsing, and a ReplicaSet not adopting a hand-made Pod.
- `launch-day-checks.txt` (lessons 10 and 11): `curl` from the node network to
  a NodePort with no endpoints and to a stopped node, and the Deployment's
  READY count while a node's Pods still show `Running`.

## Normalisation

Golden tests (`src/cli/golden/`) normalise both real and simulated output
before comparing:

| What | Real example | Normalised to |
|---|---|---|
| Pod name suffixes | `web-7c5ddbdf54-x2kqp` | `web-<hash>-<id>` |
| Ages / durations | `12s`, `5m3s`, `2 seconds ago` | `<age>` |
| Pod and node IPs | `10.244.1.5`, `172.18.0.3` | `<ip>` |
| Cluster IPs | `10.96.143.12` | `<ip>` |
| NodePorts | `31234` | `<nodeport>` |
| UIDs | `3f2c…-…` | `<uid>` |
| Timestamps | `2026-12-26T11:31:12Z` | `<time>` |
| resourceVersion | `"1234"` | `<rv>` |
| Image / layer / container IDs, digests | `sha256:…`, `9819a067617a` | `<id>` |
| Node names | `kubegame-worker2` | `<node>` |
| Build timings | `0.3s` | `<t>` |

What is *not* normalised, and so must match: column headers and order,
column alignment rules, statuses and reasons, error wording, verbs in
success messages (`created`, `configured`, `unchanged`, `scaled`, ...).
