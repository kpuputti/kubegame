# Review log: lesson 10, Services

Reviewers get the lesson files, the rendered snapshot
(`src/content/lessons/__rendered__/10-services.txt`), DESIGN,
SIMPLIFICATIONS and STORY (plus lessons 1–9 for the learner) and the
checklist, never the author's conclusions.

Real-world check: every output comes from the golden-tested simulator.
`kubectl get services` (ClusterIP and NodePort rows, `80:3xxxx/TCP`) →
`fixtures/real/k8s/get-services.txt`; `describe service` (ClusterIP and
NodePort layouts, Endpoints line) → `describe-service.txt`; `get
endpointslices` → `get-endpoints.txt`; a Service without endpoints →
`service-no-endpoints.txt`; `kubectl expose` (incl. `--type=NodePort`) →
`expose.txt`; `kubectl run … --rm -i -- nslookup` and `-- wget -qO-` against
a Service name, including kubectl's attach lines → `dns.txt`; `get nodes -o
wide` → `get-nodes.txt`. busybox `wget`'s message for a non-2xx answer
(`server returned error: HTTP/1.1 502 Bad Gateway`) checked against
busybox's `networking/wget.c` (it prints the whole status line, CR/LF
removed). `curl` failure texts follow curl 8.10+ (see the docker fixtures).

## Round 1 (2026-12-26)

Technical reviewer: 0 critical, 2 major, 7 minor. Learner reviewer: 0
critical, 3 major, 9 minor.

### Technical

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Major | NodePort callout says the terminal is "like your laptop next to a kind cluster"; with Docker Desktop (Mac, Windows) node IPs aren't reachable without `extraPortMappings`. SIMPLIFICATIONS row has the same flaw. | Callout now says "like a Linux machine running kind in Docker" and adds the Docker Desktop caveat; SIMPLIFICATIONS row rewritten. |
| 2 | Major | EndpointSlices described as listing only ready Pods; they list all selected Pods with ready/serving/terminating conditions. | Term and prose fixed: slices note readiness; not-ready Pods get no requests and `describe` leaves them out of Endpoints. |
| 3 | Minor | `no-endpoints` answer ("connection refused") not backed by a capture. | Captured on kind: busybox `wget: can't connect to remote host (…): Connection refused`, matching the sim (`fixtures/real/k8s/service-no-endpoints-connect.txt`). The same capture showed an empty slice prints PORTS `<unset>`; the sim printed the target port, now fixed with a regression test. |
| 4 | Minor | 30000–32767 is only the default NodePort range. | "(the default range)", and a chosen port must be inside "the cluster's NodePort range". |
| 5 | Minor | `run --rm -i` output differs from real kubectl for fast commands; no callout although SIMPLIFICATIONS asks for one. | Simplified callout added in step 1; SIMPLIFICATIONS row points at lesson 10. |
| 6 | Minor | `kubernetes` EndpointSlice shows 172.18.0.100, no node's address. | New SIMPLIFICATIONS row. |
| 7 | Minor | SIMPLIFICATIONS says real Endpoints are sorted; only v1 Endpoints are. | Row corrected. |
| 8 | Minor | DNS search wording ("try … after a short name") is vague. | Now: the settings add `.default.svc.cluster.local` (then the others) to the end of a short name. |
| 9 | Minor | Ingress is frozen (Gateway recommended); Pods do have IP-based DNS records. | Callout names "a Gateway or an Ingress"; quiz says "not for a Pod's name". |

### Learner

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Major | "just like `-e API_URL` in lesson 3" contradicts lesson 3, where the browser fetched the plants. | Step 1 now contrasts 1.0 (browser fetched) with 1.1 (fetches inside its container, so the address only has to work in the cluster). |
| 2 | Major | ClusterIP 10.96.135.9 is "stable", then step 3 shows 10.96.237.93. | Transcripts 3 and 4 now create the Service the same way as transcript 2, so all show 10.96.135.9; caption names it. |
| 3 | Major | Hint 3 says curl when `get deployment` shows 2/2, which is already true mid-rollout. | Hint now waits for `kubectl rollout status` to finish. (Same fix made in lesson 11's hint.) |
| 4 | Minor | Theo's "2.0 release" reads as a website release. | "Since yesterday's sprout-api 2.0 release…" |
| 5 | Minor | Kit: "Pod addresses change whenever a Pod is replaced" is not exact. | "A replacement Pod is a new Pod with its own address." |
| 6 | Minor | NodePort goal label: a correct NodePort stays unticked while the site answers 502. | Label now says "…and they answer with the plant list". |
| 7 | Minor | `---` between manifests never taught. | One sentence in step 4; the services.yaml comment reworded. |
| 8 | Minor | Where `nodePort` goes is never shown. | Commented `# nodePort: 30080` in the step 4 YAML, referenced in the text. |
| 9 | Minor | DNS never defined. | Defined in a parenthesis in step 3. |
| 10 | Minor | How Theo knew the Pod IP; `terminated (Error)` unexplained. | "Theo copied one sprout-api Pod's IP and port from `kubectl get pods -o wide`"; the last line is explained. |
| 11 | Minor | Which `get nodes -o wide` column is the node address. | "INTERNAL-IP is each node's address." |
| 12 | Minor | DNS search wording hard to parse. | Same fix as technical #8. |

Two majors from each reviewer, so round 2 runs.

## Round 2 (2026-12-26)

Technical reviewer: 0 critical, 0 major, 8 minor. Learner reviewer: 0
critical, 1 major, 13 minor.

### Technical

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Minor | `get pods -o wide` shows no port. | "copied one Pod's IP …, added sprout-api's port, 8080 (lesson 3)". |
| 2 | Minor | `-i` keeps stdin open; attaching is what shows output. | "`-i` attaches your terminal to the Pod, so you see its output". |
| 3 | Minor | The first notice is a logging warning, and telling beginners to ignore it is a poor habit. | Names the notice ("the session is recorded in the container's logs, so don't type passwords into it") and the prompt hint. |
| 4 | Minor | The `run -i` callout understates how often real kubectl misses quick commands. | "usually misses the start … often twice". |
| 5 | Minor | Docker Desktop also runs on Linux. | Callout and SIMPLIFICATIONS row say Docker Desktop on Mac, Windows or Linux. |
| 6 | Minor | Story implies an outside investor can open a NodePort link. | The investor visits the office; Rosa shows the site on her laptop on the office network (story, brief, win line). |
| 7 | Minor | Pod-to-Pod reachability needs the network-policy caveat. | Added "(unless a network policy blocks it)". |
| 8 | Minor | A re-created Service doesn't always get a new IP. | "it usually gets a new one". |

### Learner

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Major | `API_URL=http://sprout-web` (the website's own Service) passes every goal: upstream calls are one hop deep, so the website got its own page back and looked healthy. | Sim: an upstream answer must contain what the app expects (`upstream.expects`; sprout-web 1.1 expects the API's JSON), else 502. Regression test in `10-services/puzzle.test.ts`; SIMPLIFICATIONS row updated. |
| 2 | Minor | A NodePort link sent to an investor. | Same fix as technical #6. |
| 3 | Minor | No port in `-o wide`. | Same fix as technical #1. |
| 4 | Minor | The lesson never says an empty Service refuses connections, but the quiz asks. | New bullet in the `service` step. |
| 5 | Minor | How `kubectl expose` names the Service. | "with the Deployment's name and selector (`--name` picks another name)". |
| 6 | Minor | The DNS Service never appears in `get services`. | "a Service, in the `kube-system` namespace, so `kubectl get services` doesn't list it". |
| 7 | Minor | `Port: <unset> 80/TCP` looks like an error. | Bullet explains the optional port name. |
| 8 | Minor | The puzzle's `sprout-api.yaml` still says 1.1; applying it would roll back. | The setup writes the 2.0 file after the release. |
| 9 | Minor | Transcript 1 never shows `API_URL`'s value. | The prose names `http://10.244.0.2:8080`. |
| 10 | Minor | Story uses "NodePort" before it's taught; "itself" is ambiguous. | Kit: "a second Service can open the website to the office network"; Theo: "fetches the plants from sprout-api on its own". |
| 11 | Minor | Slice name suffix unexplained. | "named after its Service plus a few random characters, like a Pod's name". 443→6443 left as is: the `kubernetes` Service is out of scope. |
| 12 | Minor | `sprout-web:1.0` needs `API_URL` in lesson 3 but not in lesson 8. | Kept, reason in `docs/DECISIONS.md`: requiring it would add `env` (taught here) to every lesson 7–8 command, and no cluster lesson loads the 1.0 page. |
| 13 | Minor | Pod IPs unreachable from the terminal isn't said. | Added to the NodePort callout. |
| 14 | Minor | "two lines about attaching" is off. | Same fix as technical #3. |

One major, so round 3 runs.

## Round 3 (2026-12-26)

Technical: 0 critical, 0 major, 8 minor. Learner: 0 critical, 0 major, 14 minor.

### Technical

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Minor | The DNS server is Pods behind a Service; `get` hides it because it lists one namespace. | "runs as Pods in the `kube-system` namespace, behind a Service at 10.96.0.10; `kubectl get` lists one namespace (here `default`) unless you pass `-n`". |
| 2 | Minor | kube-proxy sets up rules; it doesn't forward traffic itself in the default mode. | "the rules kube-proxy set up on that node forward the connection". |
| 3 | Minor | Port names are required when a Service has several ports. | "a name is optional with one port, and required when a Service has several". |
| 4 | Minor | Pod IPs are reachable from outside on some clusters. | "Cluster IPs aren't reachable from outside the cluster, and on kind neither are Pod IPs". |
| 5 | Minor | A chosen nodePort must also be free. | "and not used by another Service". |
| 6 | Minor | `cluster.local` is only the default domain. | "(`cluster.local` is the default cluster domain, which kind uses)". |
| 7 | Minor | Only controller-made replacements are new Pods by design. | "A replacement from a Deployment is a new Pod". |
| 8 | Minor | SIMPLIFICATIONS nslookup row's callout column is stale. | "No (lesson 10 only looks up a full name, which matches real output)". |

### Learner

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Minor | Where Theo sees the error is unclear. | "the new website 1.1 shows an error when I load it from a test Pod". |
| 2 | Minor | `sprout-web:1.0` and `API_URL` (raised again). | Kept, see round 2 learner #12. |
| 3 | Minor | The learner never sees the website's configured address. | Transcript 1 adds `kubectl logs deployment/sprout-web` ("using API at …"), caption updated. |
| 4 | Minor | "network policy", HTTP status and "default mode" unexplained. | Glossed: "a rule limits traffic, which is beyond this course"; "200 means OK, and 5xx means the server failed"; "with the default settings". |
| 5 | Minor | `svc/` unexplained. | "(`svc` is short for Service)". |
| 6 | Minor | What the dots stand for. | "a sample request from a client in the cluster". |
| 7 | Minor | Why the lesson uses the full name with `nslookup`. | Sentence on busybox reporting every name it tried. |
| 8 | Minor | Namespace scoping of `get`. | Same fix as technical #1. |
| 9 | Minor | The `kubernetes` slice has no suffix. | "(the `kubernetes` slice is kept by the API server itself, so it has none)". |
| 10 | Minor | `describe service` has many lines not explained. | "You can ignore the other lines for now." |
| 11 | Minor | `#` in YAML unexplained. | "a line starting with `#` is a comment, which YAML ignores". |
| 12 | Minor | "give its Service `type: NodePort`" reads as changing the existing Service. | "give the website a Service with `type: NodePort`". |
| 13 | Minor | EXTERNAL-IP `<none>` unexplained. | One clause in the NodePort step. |
| 14 | Minor | The NodePort fix question doesn't say who ran `curl`. | "Rosa's demo link doesn't load, and your `curl` to the node port says it could not connect." |

No critical or major findings, and three rounds are done: lesson 10 is finished.
