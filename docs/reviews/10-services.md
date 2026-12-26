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
