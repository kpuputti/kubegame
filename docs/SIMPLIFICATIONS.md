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
| Cluster shape | Control-plane node plus workers; system pods (CoreDNS, kube-proxy, CNI) run in `kube-system`. | Worker nodes only (`node-1`…`node-3` by default); no control-plane node and no system pods. `kube-system` is empty. | Lesson 5 |
| Namespaces | Fully featured. | Only `default` is used; `-n`/`--namespace` other than `default` is rejected with a "not supported" message. | Yes, when first mentioned |
| Resource kinds | Dozens. | Pod, ReplicaSet, Deployment, Service, Endpoints, EndpointSlice, Node, Event. Other known kinds (ConfigMap, Secret, StatefulSet, Ingress, …) return `kubegame: kind "X" is not supported in this simulator yet.` | Yes |
| Volumes | Pods get a projected service-account token volume; users can add volumes. | No volumes. `-o yaml` omits the `kube-api-access-*` volume and its mount. | No |
| Admission | Many admission plugins (ServiceAccount, LimitRanger, …). | Only defaulting and validation. | No |
| Field validation | Full OpenAPI schema with strict decoding. | Schema of the fields the sim models plus a list of real-but-unmodelled fields (accepted with a warning, then ignored). Unknown fields fail with real strict-decoding wording. | No |
| `resourceVersion` | Opaque etcd revision string. | One global counter, increasing by one per write. | No |
| `managedFields` | Present on every object in `-o yaml`. | Omitted. | No |
| Events | Kept 1 hour, deduplicated by the event recorder with series. | Kept until the cap (2000 reasoning-log entries); deduplicated by (object, reason, message) with a count. | No |
| Patch errors | `apply` to an existing object reports strict-decoding errors with "error when patching". | Same wording; the JSON-patch body shown by real kubectl in some errors is omitted. | No |
| Pod update forbidden | Error lists the diff of the spec as JSON. | Same first line and field list; the JSON diff is omitted. | No |
| `kubectl explain` | Descriptions come from the OpenAPI schema. | Descriptions are short paraphrases written for the course; field names and types match. | No |
| Time zone | `describe` prints times in the client's local time zone. | Always UTC; the sim clock starts at 2026-03-02T09:00:00Z. | No |

## Scheduling and nodes

| Area | Real | Simulator | Callout |
| --- | --- | --- | --- |
| Scheduler scoring | Many score plugins (balanced allocation, image locality, topology spread…). | Filters: unschedulable, taints/tolerations, nodeSelector, pod count, CPU/memory requests. Score: fewer pods from the same owner first, then fewer pods; ties broken by the seeded RNG. | Lesson 5 (one sentence) |
| Node affinity, pod affinity, topology spread, priorities, preemption | Supported. | Not modelled. The FailedScheduling message keeps the real "preemption: …" suffix. | No |
| Node heartbeat | Kubelet renews a Lease every 10s; node controller marks NotReady after `node-monitor-grace-period` (50s in v1.37). | Same 50s grace period, checked each sim second. | No |
| Eviction after node failure | Taint-based eviction after the pod's `tolerationSeconds` (default 300s). Pods on a dead node stay `Terminating` until the node returns or is deleted. | Same: 300s default toleration, pods stay Terminating while the node is down and are removed when it comes back. | Lesson 11 |
| Node names and IPs | kind names like `kubegame-worker2`, IPs from the Docker network. | `node-1`…`node-N`, InternalIP `172.18.0.(N+1)`, pod CIDR `10.244.N.0/24`. | No |

## Kubelet and containers

| Area | Real | Simulator | Callout |
| --- | --- | --- | --- |
| Images | Pulled from real registries; any image works. | A catalogue of known images (nginx versions, busybox, alpine, images built in the Docker lessons). Unknown images fail with the real NotFound pull error. | Yes, when a learner types an image not in the catalogue |
| Pull time | Network dependent. | Fixed (4s by default), image cached per node afterwards. | No |
| Container processes | Real programs. | Each image has a behaviour model (startup logs, exit code, exit time, readiness, HTTP response). `command`/`args` are interpreted by a tiny shell (`echo`, `sleep`, `exit`, `printenv`, `&&`, `\|\|`, `;`, `$VAR`); anything else runs the image's default behaviour. | Yes, where a lesson uses commands |
| Crash back-off | Delay doubles from 10s up to 300s; reset after 10 min of running. | Same numbers. The delay is counted from the crash, so restart gaps are 10s + run time, 20s + run time, … | No |
| `Error` vs `CrashLoopBackOff` status | After a crash the container shows `Error` (terminated state) until the kubelet's next pod sync during the back-off; on v1.37 `CrashLoopBackOff` showed up 73–80s after each crash (`fixtures/real/k8s/crashloop-timeline.txt`). | Status shows `Error` for 75s after a crash, then `CrashLoopBackOff` until the restart. Short back-offs therefore go straight from `Error` to `Running`, as on the real cluster. | Lesson 6 explains that STATUS flips between `Error` and `CrashLoopBackOff` |
| Readiness | Probes. | Probes are not modelled; a container is ready once its image behaviour says it is (default: immediately after start). | No |
| Graceful termination | SIGTERM, wait up to `terminationGracePeriodSeconds`, SIGKILL. | Same, with a per-image "ignores SIGTERM" flag (shell scripts and `sleep` as PID 1 ignore it, like real PID 1 processes without a handler). | No |
| Logs | Kept by the runtime on the node. | Current and previous container's logs kept in memory, capped per container. | No |
| Resource limits | Enforced by cgroups (OOMKilled, CPU throttling). | Requests are used for scheduling only; limits are stored and shown but not enforced. | Yes, if a lesson sets limits |
| Pod IPs | From the CNI plugin. | Sequential per node within the node's pod CIDR. | No |

## Workloads

| Area | Real | Simulator | Callout |
| --- | --- | --- | --- |
| Deployment controller | Rolling update and Recreate, proportional scaling during rollouts, progress deadline. | Same algorithms (surge/unavailable fence-posts, old-RS scale-down, proportional scaling, `ProgressDeadlineExceeded`). Recreate waits until all old pods are gone. | No |
| `minReadySeconds` | Supported. | Stored, treated as 0. | No |
| Controller timing | Controllers react within milliseconds via watches. | Every controller runs once per sim second in a fixed order (scheduler → deployment → replicaset → endpoints → garbage collector → kubelets → node lifecycle). | Lesson 5 (control plane flow is shown step by step) |
| Garbage collection | Background, foreground and orphan propagation. | Background cascading delete only; `--cascade=orphan`/`foreground` not supported. | No |

## Services and networking

| Area | Real | Simulator | Callout |
| --- | --- | --- | --- |
| kube-proxy | iptables/IPVS/nftables rules pick a backend per connection. | Each request picks a ready endpoint with the seeded RNG. | Lesson 10 |
| DNS | CoreDNS resolves `svc.ns.svc.cluster.local`, short names via search domains. | `name`, `name.default`, `name.default.svc`, `name.default.svc.cluster.local` resolve to the ClusterIP; no other records. | No |
| Service types | ClusterIP, NodePort, LoadBalancer, ExternalName, headless. | ClusterIP and NodePort. LoadBalancer is rejected as not supported. | Yes |
| ClusterIP allocation | Random within the service CIDR. | Random within 10.96.0.0/16 from the seeded RNG (10.96.0.1 is the `kubernetes` Service). | No |
| Endpoints ordering | Addresses sorted by IP. | Sorted by IP. | No |
