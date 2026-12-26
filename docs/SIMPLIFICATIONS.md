# Simplifications

Every known way the simulator differs from real Kubernetes v1.38 / Docker
29.x. A simplification may leave things out or approximate timing; it must
never state something false. Items a learner could notice get a
"Simplified" callout in the lesson that shows them (column "Callout").

Ground truth: `fixtures/real/` (kind v0.33, node image v1.37.0, kubectl
v1.38.0, Docker 29.10.2). See `docs/FIXTURES.md`.

## Cluster and API

| Area | Real | Simulator | Callout |
| --- | --- | --- | --- |
| Cluster shape | Control-plane node plus workers; system pods (CoreDNS, kube-proxy, CNI) run in `kube-system`. | Worker nodes only (`node-1`…`node-3` by default); no control-plane node and no system pods. `kubectl get pods -n kube-system` prints a note that the control plane runs out of sight instead of a Pod list; lesson 5 shows real kind output for both. | Lesson 5 |
| Namespaces | Fully featured. | Only `default` is used; `-n`/`--namespace` other than `default` is rejected with a "not supported" message, except `kubectl get pods -n kube-system`, which prints a note (see Cluster shape). | No (lessons only use `default`, and the terminal says so if you try another) |
| Resource kinds | Dozens. | Pod, ReplicaSet, Deployment, Service, Endpoints, EndpointSlice, Node, Event. Other known kinds (ConfigMap, Secret, StatefulSet, Ingress, …) return `kubegame: kind "X" is not supported in this simulator yet.` | Lesson 10 names LoadBalancer, Ingress and Gateway; other kinds say so in the terminal |
| Volumes | Pods get a projected service-account token volume; users can add many volume types. | Every pod shows the `kube-api-access-*` volume and mount like the real API. User volumes: `emptyDir`, `configMap` and `secret` are validated; ConfigMaps and Secrets don't exist in the sim, so a pod that mounts one (not `optional`) stays `ContainerCreating` with real `FailedMount` events and back-off. Other volume types are accepted with a warning and ignored. | Only if a lesson uses volumes |
| Admission | Many admission plugins (ServiceAccount, LimitRanger, …). | Only defaulting and validation. | No |
| Field validation | Full OpenAPI schema with strict decoding. | Schema of the fields the sim models plus a list of real-but-unmodelled fields (accepted with a warning, then ignored). Unknown fields fail with real strict-decoding wording. | No |
| `resourceVersion` | Opaque etcd revision string. | One global counter, increasing by one per write. | No |
| `managedFields` | Stored on every object; kubectl hides them in `-o yaml` unless you pass `--show-managed-fields`. | Not stored; `--show-managed-fields` is not supported. | No |
| Events | Kept 1 hour, deduplicated by the event recorder with series; similar events (same reason, ≥10 different messages in 10 min) are combined. | Deduplicated by (object, reason, message) with a count; the same "(combined from similar events)" aggregation as client-go. Kept until the cap. | No |
| System components | Node startup, kube-proxy and IP allocator events (e.g. `IPAddressWrongReference` from the ServiceCIDR controller) appear in `get events`. | Node startup and kube-proxy start events are recorded, and again when a powered-off node comes back (`Starting kubelet.`, the pressure conditions, `NodeReady`; `fixtures/real/notes/node-return-events.txt`); `IPAddressWrongReference` and other control-plane housekeeping events are not. | No |
| Patch errors | `apply` to an existing object reports strict-decoding errors with "error when patching". | Same wording; the JSON-patch body shown by real kubectl in some errors is omitted. | No |
| Pod update forbidden | Error lists the diff of the spec as JSON. | Same first line and field list; the JSON diff is omitted. | No |
| `kubectl explain` | Descriptions come from the OpenAPI schema. | Descriptions are short paraphrases written for the course; field names and types match. | No |
| Output formats | `-o` supports json, yaml, wide, name, jsonpath, go-template, custom-columns and more. | `wide`, `yaml`, `json` and `name` (the formats in docs/DESIGN.md); others print the kubegame "not supported" message. | No |
| Control plane animation | kubectl first fetches API discovery, often GETs before writing, and every component keeps a long-running watch open on the API server. Each write by a controller, the scheduler or the kubelet also goes to etcd. | The control plane layer animates one request per command (the first write, else the first read) and the chain it sets off. Watch notifications are drawn as the API server reaching out to the component, and later etcd writes are mentioned in captions rather than drawn. Captions say the component "watches". | Lesson 5 (callout in the flow step) |
| Time zone | `describe` prints times in the client's local time zone. | Always UTC; the sim clock starts at 2026-03-02T09:00:00Z. | No |
| Terminal shell | A real shell (bash, zsh) expands `!` (history), globs, `$VAR` and parses `( )`, pipes and redirects before kubectl or docker runs. | The terminal only splits words and understands quotes and backslashes; everything else reaches kubectl as typed. An unquoted `-l !tier` or `-l app in (a,b)` works here but fails in a real shell. | Lesson 7 (selector quoting) |
| Label selector errors | kubectl sends `-l` as is; the API server answers `Error from server (BadRequest): Unable to find … that match label selector …: unable to parse requirement: …` with a parser-specific reason. | Same prefix; the reason after "unable to parse requirement:" matches real wording for `in`/`notin` without brackets and names the bad requirement otherwise. | No |

## Scheduling and nodes

| Area | Real | Simulator | Callout |
| --- | --- | --- | --- |
| Scheduler scoring | Many score plugins (balanced allocation, image locality, topology spread…). | Filters: unschedulable, taints/tolerations, nodeSelector, pod count, CPU/memory requests. Score: fewer pods from the same owner first, then fewer pods; ties broken by the seeded RNG. | No (the difference doesn't show in the lessons' placements) |
| Node affinity, pod affinity, topology spread, priorities, preemption | Supported. | Not modelled. The FailedScheduling message keeps the real "preemption: …" suffix. | No |
| Node heartbeat | Kubelet renews a Lease every 10s; node controller marks NotReady after `node-monitor-grace-period` (50s in v1.38). | Same 50s grace period, checked each sim second. | No |
| Eviction after node failure | Taint-based eviction after the pod's `tolerationSeconds` (default 300s). Pods on a dead node stay `Terminating` until the node returns, the Node object is deleted, or someone force-deletes the Pod. | Same: 300s default toleration, pods stay Terminating while the node is down and are removed when it comes back. | No |
| Node power loss | A power cut kills the node's containers. When the machine boots again, the kubelet removes Pods that were deleted meanwhile at once and starts the containers of the others again (their restart count goes up). The kubelet posts node status every 5 minutes when nothing changes, besides its 10 s Lease. | `@node-down` makes the node unreachable but keeps its containers as they were. On `@node-up`, a deleted Pod's containers get the usual grace period (30 s for sprout-api) before the Pod goes, and other Pods carry on without a restart, keeping their IPs (a real kubelet makes a new Pod sandbox, so a Pod's IP can change). Node status posting every 5 minutes is the same. | Lesson 11 (restart count); the clean-up timing is never stated |
| Node details | `describe node` shows the cloud/kind `ProviderID` and the kube-system pods on the node, whose CPU/memory requests count in "Allocated resources". | No `ProviderID`; with no system pods, allocated requests are only the learner's pods. | No |
| Node names and IPs | kind names like `kubegame-worker2`, IPs from the Docker network. | `node-1`…`node-N`, InternalIP `172.18.0.(N+1)`, pod CIDR `10.244.(N-1).0/24`. | No |

## Kubelet and containers

| Area | Real | Simulator | Callout |
| --- | --- | --- | --- |
| Images | Pulled from real registries; any image works. | A catalogue of known images (nginx versions, busybox, alpine, images built in the Docker lessons). Unknown images fail with the real pull error: `pull access denied` for a Docker Hub repository that doesn't exist (`fixtures/real/k8s/pod-bad-repo.txt`), `not found` for an unknown tag of one that does. Other registries (the course's fictional `registry.sproutwise.example`) answer `not found` for any unknown image, like a plain `registry:2`; hosted registries often answer an unknown repository with an authorization error instead. | Yes, when a learner types an image not in the catalogue |
| Pull time | Network dependent. | Scales with image size: 4s for a 60 MB image by default, at most 8s, at least 1s; the `Pulled` event reports a time up to 0.9 s less than the whole sim seconds it took, to the millisecond (as if the pull started partway through a second). Image cached per node afterwards. Which node pulls first follows the simulated scheduling (ties broken by the seeded RNG), so `Pulling`/`already present` events land on different pods than on a given real run. | No |
| Image pull back-off | After a failed pull the kubelet waits (10s, doubling up to 300s) before trying again; STATUS shows `ErrImagePull` right after a failure and `ImagePullBackOff` while waiting. The back-off is kept per image, so fixing the image starts a fresh pull at once (`fixtures/real/k8s/pod-image-change.txt`). | Same numbers and the same two statuses, but the exact moments they switch differ by a few seconds from a given real run. | No |
| Container processes | Real programs. | Each image has a behaviour model (startup logs, exit code, exit time, readiness, HTTP response). `command`/`args` (after Kubernetes' `$(VAR)` expansion) are interpreted by a tiny shell (`echo`, `sleep`, `exit`, `printenv`, `&&`, `\|\|`, `;`, `$VAR`, plus busybox `nslookup` and `wget` in busybox/alpine images) for busybox, alpine, ubuntu, debian and nginx images; `nginx …` in an nginx image runs the server. Unknown programs, including a typo in `command`, are treated as long-running processes that serve nothing, where a real container would fail to start (`StartError`, then `CrashLoopBackOff`). Images not in that list keep their own behaviour whatever the command says. | Yes, where a lesson uses commands |
| `nslookup` / `wget` in pods | Run at the moment the command executes. | Answers are worked out when the container starts (a `sleep` before `wget` doesn't see later changes). Output matches busybox 1.37, including `nslookup <short-name>` printing NXDOMAIN for the other search domains and exiting 1, and dotted names like `web.default` failing in busybox's `nslookup` (it skips the search list) while `wget http://web.default` works. NXDOMAIN lines come in a fixed order (real order varies). Only Service records exist (no pod records). | No (lesson 10 only looks up a full name, which matches real output) |
| `kubectl run -i` / `--rm` | Attaches to the container; if the container already exited, kubectl prints the logs, warns `couldn't attach … falling back to streaming logs`, and prints the logs again. | Always prints the output once, as when kubectl attaches in time. Interactive shells (`-it` with no command or just `sh`) are not simulated: a kubegame message asks for a command after `--`. Following a container that runs for more than 5 sim minutes stops with a kubegame note and leaves the pod running. | Lesson 10 (first lesson to use `run --rm`) |
| Crash back-off | Delay doubles from 10s up to 300s; reset after 10 min of running. | Same numbers. The delay is counted from the crash, so restart gaps are 10s + run time, 20s + run time, … | No |
| `Error` vs `CrashLoopBackOff` status | After a crash the container shows `Error` (terminated state) until the kubelet's next pod sync during the back-off; on v1.37 `CrashLoopBackOff` showed up 73–80s after each crash (`fixtures/real/k8s/crashloop-timeline.txt`). | Status shows `Error` for 75s after a crash, then `CrashLoopBackOff` until the restart. Short back-offs therefore go straight from `Error` to `Running`, as on the real cluster. | Lesson 6 explains that STATUS flips between `Error` and `CrashLoopBackOff` |
| Readiness | Probes. | Probes are not modelled; a container is ready once its image behaviour says it is (default: immediately after start). | No |
| Graceful termination | SIGTERM, wait up to `terminationGracePeriodSeconds`, SIGKILL. A server like nginx takes about a second to stop, so old pods show `Terminating`/`Completed` briefly during a rollout. | Same, with a per-image "ignores SIGTERM" flag (shell scripts and `sleep` as PID 1 ignore it, like real PID 1 processes without a handler). Processes that handle SIGTERM stop within the same sim second. | No |
| Logs | Kept by the runtime on the node. | Current and previous container's logs kept in memory, capped per container. | No |
| Resource limits | Enforced by cgroups (OOMKilled, CPU throttling). | Requests are used for scheduling only; limits are stored and shown but not enforced. | Yes, if a lesson sets limits |
| Pod IPs | From the CNI plugin. | Sequential per node within the node's pod CIDR. | No |

## Workloads

| Area | Real | Simulator | Callout |
| --- | --- | --- | --- |
| Deployment controller | Rolling update and Recreate, proportional scaling during rollouts, progress deadline, paused/resumed conditions. | Same algorithms (surge/unavailable fence-posts, old-RS scale-down, proportional scaling via the desired/max-replicas annotations, `ProgressDeadlineExceeded` only during a rollout, `DeploymentPaused`/`DeploymentResumed`). Recreate waits until all old pods are gone. The `revision-history` annotation on a re-used ReplicaSet is not written. | No |
| ReplicaSet scale-down | Ranks pods: unassigned, pending, not ready, deletion cost, doubled-up on a node, recently ready (log buckets), restarts, newest. | Same ranking; ties broken by pod UID, as upstream. | No |
| `minReadySeconds` | Supported. | Stored, treated as 0. | No |
| Controller timing | Controllers react within milliseconds via watches. | API-side controllers (garbage collector, deployment, replicaset, scheduler, endpoints) settle immediately after each `kubectl` write, so a `get` right after `apply` shows ReplicaSets and scheduled pods as it would on a real cluster. Kubelets and the node lifecycle controller act once per sim second. Each tick runs GC → deployment → replicaset → GC → scheduler → kubelets → node lifecycle → endpoints → replicaset → deployment. | No (lesson 5 says the control plane does all this within a split second of the apply) |
| Kubelet status lag | The kubelet's PLEG notices container exits within about a second, so a pod that just finished can still show `Running` briefly. | Container exits are seen in the same sim second. A newly scheduled pod is reported as `ContainerCreating` at once, as on a real cluster; pulling and starting wait for the next tick. | No |
| Garbage collection | Background, foreground and orphan propagation. | Background cascading delete only; `--cascade=orphan`/`foreground` not supported. | No |

## Services and networking

| Area | Real | Simulator | Callout |
| --- | --- | --- | --- |
| kube-proxy | iptables/IPVS/nftables rules pick a backend per connection. | Each request picks a ready endpoint with the seeded RNG. | Lesson 10 |
| DNS | CoreDNS resolves `svc.ns.svc.cluster.local`, short names via search domains; the DNS Service is 10.96.0.10. | Same names via the same search list (`<ns>.svc.cluster.local svc.cluster.local cluster.local`), DNS server 10.96.0.10; only Service records (ClusterIP, or ready pod IPs for headless Services). CoreDNS itself is not shown as a pod. | No |
| Service types | ClusterIP, NodePort, LoadBalancer, ExternalName, headless. | ClusterIP and NodePort. LoadBalancer is rejected as not supported. | Lesson 10 |
| ClusterIP allocation | Random within the service CIDR. | Random within 10.96.0.0/16 from the seeded RNG (10.96.0.1 is the `kubernetes` Service). | No |
| Endpoints ordering | v1 Endpoints (`get endpoints`) are sorted by IP; EndpointSlices, and so `describe service` and `get endpointslices`, keep the controller's order, which isn't sorted (`fixtures/real/k8s/describe-service.txt`). | Sorted by IP everywhere. | No |
| `kubernetes` EndpointSlice | Lists the API server's address: the control-plane node's IP (on kind, e.g. 172.19.0.2). | Lists 172.18.0.100, an address no node in `get nodes` has, since the sim shows no control-plane node. | No |
| Empty EndpointSlice | A Service that selects no Pods gets a placeholder slice with no ports and no endpoints: PORTS and ENDPOINTS both `<unset>` (`fixtures/real/k8s/service-no-endpoints-connect.txt`). | Same. | No |
| `curl` from the course terminal | On Linux with Docker Engine, the host reaches a kind node's IP (172.18.0.x) directly; with Docker Desktop (Mac, Windows, or Docker Desktop on Linux) it doesn't, and a NodePort needs kind's `extraPortMappings`. Pod IPs and ClusterIPs aren't routable from outside the cluster, so curl waits for the connect timeout (about 2 minutes on Linux). | The terminal acts as the Docker host: `curl http://NODE-IP:NODEPORT` reaches NodePort Services. A Pod IP or ClusterIP fails at once with the timeout message (`curl: (28) … after 134000 ms`); an unused port on a node fails with "Could not connect" (exit 7). | Lesson 10 |
| App-to-app calls | The app opens its own HTTP connection to its upstream. | An image can name an env var holding its upstream URL; a request to it fetches that URL through the sim's Service/DNS/Pod-IP lookup and returns the image's error page with HTTP 502 when the upstream can't be reached, or answers with something other than what the app expects (sprout-web 1.1 wants the API's JSON, so pointing it at a web page fails too). Pods called from inside the cluster that return errors give busybox `wget`'s `server returned error` line. | No |
| `sprout-web:1.0` in the cluster | One image behaves the same in Docker and in Kubernetes. | In lesson 3's Docker world, `sprout-web:1.0` exits without `API_URL`; the cluster's copy runs without it (lessons 7–8), and its logs and page differ from lesson 3's. Reason in `docs/DECISIONS.md`. | Lesson 7 |
| Powered-off nodes on the network | A stopped kind node's address refuses at once from the Docker network (`curl: (7) … Could not connect to server`, `fixtures/real/notes/launch-day-checks.txt`); on a physical network a dead host can also time out. Traffic forwarded to a Pod on a dead node is lost until the Pod is marked not ready. | `curl` to a powered-off node's NodePort fails like the kind capture. A request that reaches a Pod on a powered-off node is refused instead of timing out. | No |

## Docker

Where the simulated Docker Engine (`src/sim/docker/`) and `docker` CLI
(`src/cli/docker/`) differ from Docker Engine 29.x with BuildKit and the
containerd image store (the setup `fixtures/real/docker/` was captured
with). *Noticeable* marks items a learner could see.

### Images and registries

- **Image catalogue.** Real: any image on any registry can be pulled. Sim:
  only the base images (node:24-alpine, node:24, python:3.13-slim,
  nginx:1.27/1.28/latest, busybox:1.37/latest, alpine:3.22/latest,
  registry:2) and images a lesson adds. Other names fail with the real
  "pull access denied … may require 'docker login'" error. *Noticeable* if a
  learner tries another image.
- **Base image contents.** Real: full OS filesystems. Sim: a small virtual
  filesystem with the files lessons touch, plus a list of binaries on
  `$PATH`. History, sizes and the node:24-alpine and busybox digests come
  from the real images. *Noticeable* only by listing obscure directories.
- **Image IDs.** Real: with the containerd store the ID is the manifest
  list digest, which changes on every build because the attestation has a
  timestamp. Sim: the same (a new ID per build), but digests are
  deterministic hashes, not real sha256 of content. *Not noticeable.*
- **Base layers pulled during a build.** Real: BuildKit downloads the base
  image layers but does not tag the base image. Sim: the same. Layers count
  as present for the "unpacking" timing.
- **EXTRA column.** Real and sim: `docker images` shows `U` for an image any
  container (running or stopped) was created from
  (`fixtures/real/docker/run-pull.txt`). Other EXTRA flags are not modelled.
- **Pull progress.** Real (no TTY): each layer prints `Pulling fs layer`,
  `Download complete` and `Pull complete`, interleaved in an order that
  varies between pulls, plus one or two `Download complete` lines for other
  blobs (`fixtures/real/docker/pull-fresh.txt`). Sim: the same lines in a
  fixed order (all starts, all downloads, then unpacks) with one extra blob
  line. Layers the machine already has (image deleted, layers kept) print
  `Pulling fs layer` then `Already exists`; when the same image is still
  there under another name, no layer lines at all
  (`fixtures/real/docker/pull-existing.txt`, `pull.txt`). Real Docker then
  also prints a stray `Pull complete` for some existing layers; the sim
  doesn't. *Not noticeable.*
- **Terminal (TTY) output.** The sim prints Docker output in the form Docker
  uses when it is not attached to an interactive terminal (how the fixtures
  were captured), except `docker build`, which shows BuildKit's final
  terminal frame (`[+] Building … FINISHED`; see Builds). In a real
  interactive terminal, Docker 29 also prints a
  right-aligned legend line (`i Info →   U  In Use`) above the `docker images`
  table when an image is in use (checked under a pseudo-terminal on Docker
  29.10.2), and redraws pull/push progress in place, ending with one line per
  layer. *Noticeable* side by side with real Docker; nothing the lessons say
  depends on it.
- **Push.** Real: pushes every blob, with "Pushed" / "Layer already
  exists" / "Mounted from <repo>" / "Already exists" lines and real byte
  counts; registries check blobs per repository, so the first push to a new
  repository uploads the base image's layers too
  (`fixtures/real/docker/push-repos.txt`). Sim: blob list is the non-empty
  layers (top first), then the config and one attestation blob that is the
  same in every image; a blob already in the target repository says "Layer
  already exists" ("Already exists" for the attestation blob), everything
  else "Pushed". Real Docker sometimes mounts a blob from another repository
  on the same registry ("Mounted from"); the sim always uploads it. Blob
  order differs between real pushes; size of the manifest list is always
  856. *Not noticeable* in normal use.
- **Docker Hub.** Real: `docker push` to Hub works after `docker login` (to
  your own namespace). Sim: there is no login; every Hub push is denied with
  real Docker 29's unauthenticated answer, "push access denied, repository
  does not exist or may require authorization: server message:
  insufficient_scope: authorization failed", after one `Waiting` line per
  blob (real Docker shows `Waiting` for a subset of the blobs, repeated
  while it retries; `fixtures/real/docker/push-repos.txt`). *Noticeable*, by
  design.
- **Team registry login.** Real: most private registries need `docker
  login` before a push (a bare `registry:2` doesn't). Sim: the course's team
  registry (`registry.sproutwise.example`) accepts pushes and pulls without
  login. Lesson 2 says so in a Simplified callout.
- **Local registry storage.** Real: a `registry:2` container keeps data in
  an anonymous volume that survives `docker rm` (as a dangling volume) but
  a new container gets a new empty volume. Sim: removing the registry
  container drops its data; a new registry starts empty. *Not noticeable.*

### Builds

- **Instructions.** Real: all Dockerfile instructions. Sim: FROM, WORKDIR,
  COPY (with globs and `.dockerignore`), ADD (treated like COPY; URLs and
  archive extraction are not modelled), RUN, ENV,
  EXPOSE, CMD, ENTRYPOINT, LABEL, USER, STOPSIGNAL, VOLUME, MAINTAINER.
  ARG, HEALTHCHECK, SHELL, ONBUILD, multi-stage builds and `COPY --from`
  print the kubegame "not supported" message. *Noticeable* if used.
- **RUN commands.** Real: runs any program. Sim: emulates echo, printf,
  true/false, exit, mkdir, touch, rm, cat, ls, cd, `&&`/`||`/`;`, npm
  (install, ci, run, start, test), pip/pip3/`python -m pip`, apk and
  apt-get. Unknown commands succeed silently and add an empty layer.
  *Noticeable* only with commands whose output a learner expects.
- **npm.** Real: resolves the dependency tree from the registry. Sim:
  package counts and sizes come from a table (express = 65 packages);
  `node_modules/<dep>/package.json` is created for direct dependencies.
  Funding lines and the EUSAGE option list are left out. `npm install`
  with no package.json succeeds with "up to date, audited 1 package" and
  writes a lockfile, which is what npm 11 does. *Noticeable* only by
  comparing with real npm output.
- **pip.** Real: installs requirements and their dependencies. Sim:
  installs only the listed packages, one `site-packages/<module>/` each.
  *Noticeable* if a learner counts packages.
- **Timings.** Real: wall-clock. Sim: derived from the work done (e.g.
  `npm install` takes 1 s plus 0.02 s per package). The build advances the
  sim clock by the total.
- **TTY output.** Real: live redrawing progress sized to the terminal.
  Sim: only the final frame, always 80 columns wide. *Noticeable* on wide
  terminals (lines are cut at 80).
- **Error box.** Real and sim both show the last log lines of the failed
  step in the `------` box; the sim keeps the last 10. *Not noticeable.*
- **Unknown flags on build.** The sim uses the docker CLI's exit code 125
  for flag errors; buildx may differ (unverified).

### Containers

- **Processes.** Real: runs the program. Sim: a "program" (configured per
  script by the lesson) decides startup logs, ports it listens on, its HTTP
  response and when it exits. Without one, a heuristic guesses server vs
  one-shot script from the source. *Noticeable* if a learner edits app
  code in ways the program does not model.
- **Node stack traces.** Real: exact frames for the running Node version.
  Sim: a fixed stack for Node v24; line numbers are approximate.
  *Noticeable* only when comparing line numbers.
- **Python output buffering.** Real: Python buffers stdout when not on a
  TTY, so `print` output can appear late in `docker logs`. Sim: output
  appears at once. *Noticeable* rarely.
- **Foreground `docker run` of a long-running server.** Real: the terminal
  stays attached to the container's output until the container stops
  (Ctrl+C passes a signal to the app, which an app running as the
  container's main process ignores unless its code handles it). Sim: you get the prompt back with a
  kubegame note telling you to use `docker logs` and `docker stop`.
  *Noticeable*, by design. Short-lived containers (up to 120 s) run to
  completion in the foreground as in real Docker.
- **Interactive containers.** Real: `docker run -it … sh` opens a shell.
  Sim: not supported for shells and REPLs (kubegame message); `-it` with a
  normal command runs it. *Noticeable.*
- **`docker stop`.** Real: stops containers in parallel. Sim: signals all
  of them at once and advances the clock until the last one exits, so the
  timing matches; output order is the order typed. Exit codes on stop:
  processes that ignore SIGTERM as PID 1 (node, python, `sh -c`) get
  SIGKILL after the timeout (137); nginx exits 0; npm start exits 143;
  registry:2 exits 2. *Not noticeable.*
- **Networking.** Real: bridge network, container IPs, DNS between
  containers on user networks. Sim: only host port publishing (`-p`, `-P`)
  for requests from the learner's shell. `docker network` and container to
  container traffic are not supported. *Noticeable* if tried.
- **HTTP.** Real: full HTTP. Sim: GET-style requests from `curl` to
  published ports. nginx serves files from the image's html directory with
  its real 404 page; the page body uses LF line endings in the terminal
  while the access log counts the CRLF bytes nginx really sends. `curl`
  errors follow curl 8.10 and later ("Could not connect to server";
  `fixtures/real/docker/curl-refused.txt`); curl 8.5 and older say
  "Couldn't connect to server". The sim ends every response body with a
  newline, so the prompt starts on a new line even when the app sent none.
  *Not noticeable.*
- **Browsers and CORS.** Real: a page served from `http://pebble` that
  calls `http://pebble:8080` makes a cross-origin request, and the browser
  blocks it unless the API sends an `Access-Control-Allow-Origin` header
  (the sample sprout-api source doesn't). Sim: there is no browser; the
  story assumes the page can load the plants. *Not noticeable* (the course
  never runs a browser).
- **Logs.** Real: stdout and stderr streams with timestamps. Sim: the same
  split, timestamps on the sim clock. `docker logs -f` prints what is
  there and returns. *Noticeable* for `-f`.
- **Container names.** Real and sim both pick `adjective_surname`; the sim
  uses the seeded RNG and a shorter word list.

### Not modelled

`docker exec`, `inspect`, `rmi`, `start`, `restart`, `kill`, `cp`,
`commit`, `volume`, `network`, `compose`, `login`, `system`, `stats` and
other commands print the kubegame "not supported" message. Flags that
change behaviour we do not model (`-v`, `--network`, `--restart`, `-w`,
`-u`, `--platform`, `--build-arg`, …) do the same.
