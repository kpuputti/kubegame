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
