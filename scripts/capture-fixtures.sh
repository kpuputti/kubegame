#!/usr/bin/env bash
# Captures real kubectl and docker output into fixtures/real/ so the
# simulator can be golden-tested against it. See docs/FIXTURES.md.
#
# Usage: scripts/capture-fixtures.sh [all|k8s|docker]
#
# Safety: only ever touches the game's own kind cluster ("kubegame",
# context "kind-kubegame") through the project-local kubeconfig, and only
# docker containers/images it names itself (prefix "kgfx-").
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CTX="kind-kubegame"
CLUSTER="kubegame"
NODE_IMAGE="kindest/node:v1.37.0" # no v1.38 kind image exists yet; see docs/FIXTURES.md
OUT_K8S="$ROOT/fixtures/real/k8s"
OUT_DOCKER="$ROOT/fixtures/real/docker"
MANIFESTS="$ROOT/fixtures/manifests"
APPS="$ROOT/fixtures/apps"
MODE="${1:-all}"

if [ "${KUBECONFIG:-}" != "$ROOT/.kube/config" ]; then
  echo "refusing to run: KUBECONFIG must be the project-local $ROOT/.kube/config" >&2
  exit 1
fi

# kubectl with --context kind-kubegame, inserted before any `--` so it never
# ends up in a container command and never comes before a subcommand.
k() {
  local args=() inserted=0 a
  for a in "$@"; do
    if [ "$a" = "--" ] && [ $inserted -eq 0 ]; then
      args+=(--context "$CTX")
      inserted=1
    fi
    args+=("$a")
  done
  [ $inserted -eq 0 ] && args+=(--context "$CTX")
  kubectl "${args[@]}"
}

KUBECTL_VERSION="$(kubectl version --client -o json | jq -r .clientVersion.gitVersion)"
DOCKER_VERSION="$(docker version --format '{{.Server.Version}}')"
KIND_VERSION="$(kind version | awk '{print $2}')"
SERVER_VERSION="(not started)"

# --- capture helpers ---------------------------------------------------------
# Each fixture file holds one or more blocks:
#   $ <command as the learner would type it>
#   <combined stdout+stderr>
#   [exit <code>]

header() { # file scenario
  {
    echo "# scenario: $2"
    echo "# kubectl: $KUBECTL_VERSION  server: $SERVER_VERSION  kind: $KIND_VERSION  docker: $DOCKER_VERSION"
    echo "# captured: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo
  } >"$1"
}

# Print args the way a learner would type them: words with spaces or shell
# characters in single quotes.
shell_words() {
  local w out=()
  for w in "$@"; do
    if [[ "$w" =~ [[:space:]\(\)\'\"\;\&\|\<\>\$\*] ]]; then
      out+=("'${w//\'/\'\\\'\'}'")
    else
      out+=("$w")
    fi
  done
  echo "${out[*]}"
}

# kc <scenario> <kubectl args...>: run kubectl and append a block.
kc() {
  local scenario="$1"
  shift
  local file="$OUT_K8S/$scenario.txt"
  [ -f "$file" ] || header "$file" "$scenario"
  local out code
  out="$(cd "$MANIFESTS" && k "$@" 2>&1)"
  code=$?
  {
    echo "\$ kubectl $(shell_words "$@")"
    [ -n "$out" ] && echo "$out"
    echo "[exit $code]"
    echo
  } >>"$file"
}

# dc <scenario> <docker args...>: run docker in the scenario's app dir.
DOCKER_DIR="$APPS/hello"
dc() {
  local scenario="$1"
  shift
  local file="$OUT_DOCKER/$scenario.txt"
  [ -f "$file" ] || header "$file" "$scenario"
  local out code
  out="$(cd "$DOCKER_DIR" && docker "$@" 2>&1)"
  code=$?
  # `docker ps` / `docker images` list everything on the host. Keep the
  # header and only rows for objects this script created or pulled.
  case "$1" in
    ps | images)
      out="$(awk 'NR==1 || /kgfx|busybox|node:24-alpine|registry:2/' <<<"$out")"
      ;;
  esac
  {
    echo "\$ docker $(shell_words "$@")"
    [ -n "$out" ] && echo "$out"
    echo "[exit $code]"
    echo
  } >>"$file"
}

log() { echo "[capture] $*" >&2; }

wait_ready() { k wait --for=condition=Ready "$@" --timeout=180s >/dev/null 2>&1 || log "warning: not ready: $*"; }

wait_restarts() { # pod minRestarts
  local i
  for i in $(seq 1 60); do
    local r
    r="$(k get pod "$1" -o jsonpath='{.status.containerStatuses[0].restartCount}' 2>/dev/null || echo 0)"
    [ "${r:-0}" -ge "$2" ] && return 0
    sleep 3
  done
  log "warning: $1 did not reach $2 restarts"
}

wait_waiting_reason() { # pod reason
  local i
  for i in $(seq 1 60); do
    local r
    r="$(k get pod "$1" -o jsonpath='{.status.containerStatuses[0].state.waiting.reason}' 2>/dev/null)"
    [ "$r" = "$2" ] && return 0
    sleep 2
  done
  log "warning: $1 never reached waiting reason $2"
}

# --- kubernetes ----------------------------------------------------------------

cleanup_cluster() {
  if kind get clusters 2>/dev/null | grep -qx "$CLUSTER"; then
    log "deleting kind cluster $CLUSTER"
    kind delete cluster --name kubegame >/dev/null 2>&1
  fi
}

capture_k8s() {
  rm -rf "$OUT_K8S"
  mkdir -p "$OUT_K8S"
  cleanup_cluster

  log "creating kind cluster $CLUSTER ($NODE_IMAGE)"
  kind create cluster --name kubegame --image "$NODE_IMAGE" --config "$MANIFESTS/kind-cluster.yaml" --wait 180s >&2 || {
    log "kind create failed"
    exit 1
  }
  SERVER_VERSION="$(k version -o json | jq -r .serverVersion.gitVersion)"
  k wait --for=condition=Ready nodes --all --timeout=180s >/dev/null

  # Pre-pull images on every node so pull timing doesn't make fixtures flaky.
  for img in nginx:1.27 nginx:1.28 busybox:1.37; do
    docker pull -q "$img" >/dev/null
    kind load docker-image "$img" --name kubegame >/dev/null 2>&1 || log "warning: could not load $img"
  done

  log "cluster basics"
  kc cluster-info cluster-info
  kc version version
  kc get-nodes get nodes
  kc get-nodes get nodes -o wide
  kc get-nodes get nodes --show-labels
  kc kube-system get pods -n kube-system
  kc kube-system get pods -n kube-system -o wide
  kc describe-node describe node kubegame-worker
  kc empty get pods
  kc empty get deployments
  kc empty get pods -A -l app=nothing

  log "kubectl run and pods"
  kc run run hello-run --image=nginx:1.27
  kc run run hello-run --image=nginx:1.27
  kc run run labelled --image=nginx:1.27 --labels="app=shop,tier=frontend" --port=80
  kc run run once --image=busybox:1.37 --restart=Never -- echo "hi there"
  kc run-dry-run run dry --image=nginx:1.27 --dry-run=client -o yaml
  wait_ready pod/hello-run pod/labelled
  sleep 3
  kc get-pods get pods
  kc get-pods get pods -o wide
  kc get-pods get pods --show-labels
  kc get-pods get pods -l app=shop
  kc get-pods get pods -l 'tier in (frontend,backend)'
  kc get-pods get pods -l app!=shop
  kc get-pods get pod hello-run
  kc get-pods get pod hello-run labelled
  kc get-pods get pods hello-run -o name
  kc get-pod-yaml get pod hello-run -o yaml
  kc get-pod-json get pod hello-run -o json
  kc describe-pod describe pod hello-run
  kc logs logs once
  kc logs logs hello-run
  kc label label pod hello-run env=dev
  kc label label pod hello-run env=prod
  kc label label pod hello-run env=prod --overwrite
  kc label label pod hello-run env-
  kc label get pod hello-run --show-labels

  log "apply / create a pod manifest"
  kc apply-pod apply -f hello-pod.yaml
  kc apply-pod apply -f hello-pod.yaml
  wait_ready pod/hello
  kc apply-pod apply -f errors/pod-update.yaml
  kc create create -f hello-pod.yaml
  kc delete delete pod hello
  kc delete delete pod hello
  kc delete delete -f hello-pod.yaml
  kc delete delete pod hello-run labelled once
  kc delete get pods

  log "errors"
  kc errors get foo
  kc errors get pod nope
  kc errors get pods --colour=always
  kc errors describe pod nope
  kc errors logs nope
  kc errors apply -f errors/invalid-yaml.yaml
  kc errors apply -f errors/missing-image.yaml
  kc errors apply -f errors/missing-selector.yaml
  kc errors apply -f errors/selector-mismatch.yaml
  kc errors apply -f errors/unknown-field.yaml
  kc errors apply -f errors/wrong-apiversion.yaml
  kc errors apply -f does-not-exist.yaml
  kc errors scale deployment nope --replicas=2
  kc errors run
  kc errors run Bad --image=nginx:1.27
  kc errors create deployment
  kc errors scale deployment web
  kc errors frobnicate

  log "lifecycle"
  kc lifecycle apply -f lifecycle.yaml
  sleep 4
  kc lifecycle get pods
  wait_ready pod/slow-stop-pod
  wait_restarts crash-pod 1
  kc lifecycle get pods
  wait_waiting_reason badimage-pod ImagePullBackOff
  wait_restarts crash-pod 3
  wait_waiting_reason crash-pod CrashLoopBackOff
  kc lifecycle get pods
  kc lifecycle get pods -o wide
  kc describe-pod-pending describe pod pending-pod
  kc describe-pod-creating describe pod creating-pod
  kc describe-pod-crash describe pod crash-pod
  kc describe-pod-badimage describe pod badimage-pod
  kc describe-pod-completed describe pod complete-pod
  kc describe-pod-failed describe pod failed-pod
  kc logs logs crash-pod
  kc logs logs crash-pod --previous
  kc logs logs complete-pod
  kc logs logs complete-pod --previous
  kc logs logs creating-pod
  kc logs logs pending-pod
  kc logs logs badimage-pod
  kc get-pod-yaml-crash get pod crash-pod -o yaml
  kc lifecycle delete pod slow-stop-pod --wait=false
  sleep 1
  kc lifecycle get pods
  kc describe-pod-terminating describe pod slow-stop-pod
  kc lifecycle delete -f lifecycle.yaml --wait=false
  k delete pods --all --force --grace-period=0 >/dev/null 2>&1
  sleep 3

  log "deployments"
  kc create-deployment create deployment web --image=nginx:1.27 --replicas=3 --port=80
  kc create-deployment create deployment web --image=nginx:1.27
  kc create-deployment create deployment api --image=nginx:1.27 --dry-run=client -o yaml
  kc get-deployments get deployments
  sleep 1
  kc get-deployments get deploy web
  k rollout status deployment/web --timeout=120s >/dev/null
  kc get-deployments get deployments
  kc get-deployments get deployments -o wide
  kc get-deployments get deployment web --show-labels
  kc get-deployment-yaml get deployment web -o yaml
  kc get-replicasets get replicasets
  kc get-replicasets get rs -o wide
  kc get-replicasets get rs --show-labels
  kc get-replicaset-yaml get rs -l app=web -o yaml
  kc get-pods-deployment get pods
  kc get-pods-deployment get pods -o wide
  kc get-pods-deployment get pods --show-labels
  kc describe-deployment describe deployment web
  kc describe-replicaset describe rs -l app=web
  kc logs logs deployment/web

  log "self-healing"
  FIRST_POD="$(k get pods -l app=web -o jsonpath='{.items[0].metadata.name}')"
  k delete pod "$FIRST_POD" --wait=false >/dev/null
  sleep 1
  kc self-healing get pods
  sleep 8
  kc self-healing get pods
  kc self-healing get events --field-selector involvedObject.kind=ReplicaSet

  log "scale"
  kc scale scale deployment web --replicas=5
  sleep 1
  kc scale get pods
  kc scale get deployment web
  k rollout status deployment/web --timeout=120s >/dev/null
  kc scale get deployment web
  kc scale scale deployment/web --replicas=2
  sleep 1
  kc scale get pods
  sleep 3
  kc scale scale deployment web --replicas=0
  sleep 3
  kc scale get deployment web
  kc scale get pods
  kc scale scale deployment web --replicas=3
  k rollout status deployment/web --timeout=120s >/dev/null

  log "rolling update"
  kc rollout rollout history deployment/web
  kc rollout set image deployment/web nginx=nginx:1.28
  kc rollout rollout status deployment/web --timeout=120s
  kc rollout get rs
  kc rollout get pods
  kc rollout rollout history deployment/web
  kc rollout annotate deployment/web kubernetes.io/change-cause="update nginx to 1.28" --overwrite
  kc rollout rollout history deployment/web
  kc rollout rollout history deployment/web --revision=2
  kc rollout set image deployment/web nginx=nginx:9.99-does-not-exist
  kc rollout rollout status deployment/web --timeout=20s
  kc rollout get pods
  kc rollout get rs
  kc rollout get deployment web
  kc describe-deployment-stuck describe deployment web
  kc rollout rollout undo deployment/web
  kc rollout rollout status deployment/web --timeout=120s
  kc rollout rollout history deployment/web
  kc rollout rollout undo deployment/web --to-revision=1
  k rollout status deployment/web --timeout=120s >/dev/null
  kc rollout rollout history deployment/web
  kc rollout rollout undo deployment/web --to-revision=42
  kc rollout rollout restart deployment/web
  k rollout status deployment/web --timeout=120s >/dev/null
  kc rollout rollout history deployment/web
  kc rollout get rs
  kc rollout set image deployment/web wrong=nginx:1.28
  kc rollout rollout pause deployment/web
  kc rollout rollout resume deployment/web

  log "apply a deployment"
  k delete deployment web >/dev/null
  sleep 2
  kc apply-deployment apply -f web-deployment.yaml
  kc apply-deployment apply -f web-deployment.yaml
  kc apply-deployment apply -f web-deployment-4.yaml
  kc apply-deployment apply -f errors/immutable-selector.yaml
  kc apply-deployment get deployment web
  k rollout status deployment/web --timeout=120s >/dev/null
  kc apply-deployment get deployment web -o yaml
  kc apply-multi apply -f web-all.yaml
  kc apply-multi apply -f web-all.yaml

  log "services"
  kc expose expose deployment web --port=80 --target-port=80
  kc expose expose deployment web --port=80
  kc expose expose deployment web --port=80 --type=NodePort --name=web-public
  kc expose expose pod nope --port=80
  sleep 3
  kc get-services get services
  kc get-services get svc -o wide
  kc get-services get svc web
  kc get-service-yaml get svc web -o yaml
  kc get-service-yaml get svc web-public -o yaml
  kc describe-service describe service web
  kc describe-service describe service web-public
  kc get-endpoints get endpoints
  kc get-endpoints get endpoints web
  kc get-endpoints get endpointslices
  kc get-endpoints get endpointslices -l kubernetes.io/service-name=web -o yaml
  kc describe-endpoints describe endpoints web
  kc dns run dns-test --image=busybox:1.37 --restart=Never --rm -i -- nslookup web.default.svc.cluster.local
  kc dns run curl-test --image=busybox:1.37 --restart=Never --rm -i -- wget -qO- -T 5 http://web
  kc dns run curl-test2 --image=busybox:1.37 --restart=Never --rm -i -- wget -qO- -T 5 http://web.default.svc.cluster.local
  # Selector that matches nothing: the Service has no endpoints.
  kc service-no-endpoints create service clusterip lonely --tcp=80:80
  sleep 2
  kc service-no-endpoints get endpoints lonely
  kc service-no-endpoints describe service lonely
  kc get-all get all

  log "events and explain"
  kc get-events get events
  kc get-events get events --field-selector type=Warning
  kc explain explain pod
  kc explain explain deployment.spec.replicas
  kc explain explain pod.spec.containers.image
  kc explain explain service.spec.type

  log "cascading delete"
  kc delete-cascade delete deployment web
  kc delete-cascade get pods
  kc delete-cascade get rs
  kc delete-cascade delete service web web-public lonely
  kc delete-cascade delete -f web-all.yaml
  k wait --for=delete pod --all --timeout=90s >/dev/null 2>&1

  log "crash loop timeline (status every 5s for ~7 minutes)"
  k run crashloop --image=busybox:1.37 -- sh -c 'echo "crashing"; exit 1' >/dev/null
  local start
  header "$OUT_K8S/crashloop-timeline.txt" crashloop-timeline
  start=$(date +%s)
  for _ in $(seq 1 84); do
    echo "# t=$(($(date +%s) - start))s" >>"$OUT_K8S/crashloop-timeline.txt"
    kc crashloop-timeline get pod crashloop
    sleep 5
  done
  kc crashloop-timeline describe pod crashloop
  kc crashloop-timeline get pod crashloop -o jsonpath='{.status.containerStatuses[0].state}'
  k delete pod crashloop --grace-period=0 --force >/dev/null 2>&1

  log "node failure"
  k create deployment spread --image=nginx:1.27 --replicas=6 >/dev/null
  k rollout status deployment/spread --timeout=180s >/dev/null
  kc node-failure get pods -o wide
  docker stop kubegame-worker2 >/dev/null
  log "stopped kubegame-worker2; waiting for NotReady"
  for _ in $(seq 1 60); do
    s="$(k get node kubegame-worker2 -o jsonpath='{.status.conditions[?(@.type=="Ready")].status}')"
    [ "$s" != "True" ] && break
    sleep 5
  done
  sleep 5
  kc node-failure get nodes
  kc node-failure get pods -o wide
  kc node-failure describe node kubegame-worker2
  log "waiting ~320s for pod eviction (default 300s unreachable toleration)"
  sleep 320
  kc node-failure get pods -o wide
  kc node-failure get deployment spread
  kc node-failure get events --field-selector involvedObject.kind=Node
  docker start kubegame-worker2 >/dev/null

  log "done; cluster is deleted on exit"
}

# --- docker --------------------------------------------------------------------

cleanup_docker() {
  docker rm -f kgfx-web kgfx-web2 kgfx-crash kgfx-registry kgfx-env >/dev/null 2>&1
  docker rmi -f kgfx-hello:1.0 kgfx-hello:1.1 kgfx-hello:latest kgfx-crasher:1.0 localhost:15055/kgfx-hello:1.0 >/dev/null 2>&1
  [ -f "$APPS/hello/server.js.bak" ] && mv "$APPS/hello/server.js.bak" "$APPS/hello/server.js"
  return 0
}

cleanup_all() {
  cleanup_docker
  cleanup_cluster
}
trap cleanup_all EXIT

capture_docker() {
  rm -rf "$OUT_DOCKER"
  mkdir -p "$OUT_DOCKER"
  cleanup_docker
  docker pull -q node:24-alpine >/dev/null
  docker pull -q busybox:1.37 >/dev/null

  log "build"
  DOCKER_DIR="$APPS/hello"
  # --no-cache for the first build so the cold-cache output is captured.
  dc build build --no-cache --progress=plain -t kgfx-hello:1.0 .
  dc build-cached build --progress=plain -t kgfx-hello:1.0 .
  # Change the app source: layers before COPY server.js stay cached.
  sed -i.bak 's/hello from the container/hello from version 1.1/' "$APPS/hello/server.js"
  dc build-partial build --progress=plain -t kgfx-hello:1.1 .
  mv "$APPS/hello/server.js.bak" "$APPS/hello/server.js"
  dc build-error build --progress=plain -t kgfx-hello:bad -f Dockerfile.missing .
  dc images images
  dc images images kgfx-hello
  dc tag tag kgfx-hello:1.0 kgfx-hello:latest
  dc tag images kgfx-hello
  dc history history kgfx-hello:1.0

  log "run"
  dc run run -d -p 18089:3000 --name kgfx-web kgfx-hello:1.0
  sleep 2
  dc ps ps
  out="$(curl -s http://localhost:18089/ 2>&1)"
  echo "# curl http://localhost:18089/ -> $out" >>"$OUT_DOCKER/ps.txt"
  curl -s http://localhost:18089/orders >/dev/null 2>&1
  dc logs logs kgfx-web
  dc port-conflict run -d -p 18089:3000 --name kgfx-web2 kgfx-hello:1.0
  dc port-conflict ps -a --filter name=kgfx-web2
  dc name-conflict run -d -p 18090:3000 --name kgfx-web kgfx-hello:1.0
  dc run-env run -d -e GREETING=hej -p 18091:3000 --name kgfx-env kgfx-hello:1.0
  sleep 2
  out="$(curl -s http://localhost:18091/ 2>&1)"
  echo "# curl http://localhost:18091/ -> $out" >>"$OUT_DOCKER/run-env.txt"
  dc run-missing run -d nope-not-an-image:1.0
  dc stop stop kgfx-web
  dc stop ps
  dc stop ps -a --filter name=kgfx-
  dc rm rm kgfx-web
  dc rm rm kgfx-env
  dc rm rm -f kgfx-env
  dc rm rm kgfx-nope

  log "crash"
  DOCKER_DIR="$APPS/crasher"
  dc crash build --progress=plain -t kgfx-crasher:1.0 .
  dc crash run --name kgfx-crash kgfx-crasher:1.0
  dc crash ps -a --filter name=kgfx-crash
  dc crash logs kgfx-crash
  DOCKER_DIR="$APPS/hello"

  log "registry push/pull"
  docker run -d -p 15055:5000 --name kgfx-registry registry:2 >/dev/null
  sleep 2
  dc push tag kgfx-hello:1.0 localhost:15055/kgfx-hello:1.0
  dc push push localhost:15055/kgfx-hello:1.0
  docker rmi localhost:15055/kgfx-hello:1.0 >/dev/null 2>&1
  dc pull pull localhost:15055/kgfx-hello:1.0
  dc pull pull localhost:15055/kgfx-hello:9.9
  dc pull pull busybox:1.37

  dc errors frobnicate
  dc errors run --frobnicate busybox:1.37
  dc errors logs kgfx-nope
  dc errors stop kgfx-nope
  cleanup_docker
}

case "$MODE" in
  k8s) capture_k8s ;;
  docker) capture_docker ;;
  all)
    capture_docker
    capture_k8s
    ;;
  *)
    echo "usage: $0 [all|k8s|docker]" >&2
    exit 2
    ;;
esac
