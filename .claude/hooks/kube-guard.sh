#!/usr/bin/env bash
# PreToolUse guard for Bash: kubectl and kind may only touch the game's own
# local kind cluster ("kubegame", context "kind-kubegame"), configured in the
# project-local kubeconfig at $CLAUDE_PROJECT_DIR/.kube/config.
#
# Blocks (exit 2, reason on stderr) when a command involving kube tooling:
#   - runs while KUBECONFIG isn't the project-local file (fails closed)
#   - overrides the kubeconfig (KUBECONFIG=..., --kubeconfig, unset KUBECONFIG)
#   - references a .kube directory outside the project (e.g. ~/.kube)
#   - targets another context/cluster/server/user (--context, --cluster,
#     --server/-s, --token, --user, --as)
#   - edits kubeconfig entries (kubectl config set-*/use-context other)
#   - uses a kind cluster other than "kubegame", or `kind delete clusters --all`
#   - when the project kubeconfig points at any non-localhost API server
set -euo pipefail

input=$(cat)
cmd=$(jq -r '.tool_input.command // ""' <<<"$input")
dir="${CLAUDE_PROJECT_DIR:-$(pwd)}"
expected="$dir/.kube/config"
ctx="kind-kubegame"

deny() {
  echo "kube-guard: $1. kubectl and kind may only use the game's own local kind cluster (kind cluster 'kubegame', context '$ctx', KUBECONFIG=$expected, which is already set). Don't try to work around this; if this blocked a file write, use the Write tool instead." >&2
  exit 2
}

# Command-position match for a tool name: start, or after ; & | ( ` $( or whitespace.
at_cmd() { grep -qE "(^|[;&|(\`[:space:]])$1([[:space:]]|$)" <<<"$cmd"; }

uses_kubectl=0; uses_kind=0
at_cmd 'kubectl' && uses_kubectl=1
grep -qE "(^|[;&|(\`[:space:]])kind[[:space:]]+(create|delete|get|export|load|build)" <<<"$cmd" && uses_kind=1
mentions_kube=0
grep -qE 'KUBECONFIG|\.kube([/[:space:]"'"'"']|$)' <<<"$cmd" && mentions_kube=1

# Other kube tools are not needed for this project.
for t in helm k9s kubectx kubens kubie stern; do
  at_cmd "$t" && deny "'$t' is not allowed"
done

[ $uses_kubectl -eq 1 ] || [ $uses_kind -eq 1 ] || [ $mentions_kube -eq 1 ] || exit 0

# Kubeconfig overrides and references outside the project.
grep -q 'KUBECONFIG' <<<"$cmd" && deny "don't set, unset or reference KUBECONFIG"
grep -qE -- '--kubeconfig' <<<"$cmd" && deny "don't pass --kubeconfig"
stripped=${cmd//"$expected"/}
stripped=${stripped//"$dir/.kube"/}
if grep -qE '(~|\$HOME|\$\{HOME\}|/Users/[^/[:space:]]+|/home/[^/[:space:]]+|/root|/var/root)/\.kube' <<<"$stripped"; then
  deny "don't reference a .kube directory outside the project"
fi

if [ $uses_kubectl -eq 1 ] || [ $uses_kind -eq 1 ]; then
  # Fail closed if the project kubeconfig isn't in effect.
  [ "${KUBECONFIG:-}" = "$expected" ] || deny "KUBECONFIG is '${KUBECONFIG:-<unset>}', not the project-local file"

  # Every API server in the project kubeconfig must be local.
  if [ -f "$expected" ]; then
    servers=$(kubectl --kubeconfig "$expected" config view -o jsonpath='{range .clusters[*]}{.cluster.server}{"\n"}{end}' 2>/dev/null || echo "UNREADABLE")
    while IFS= read -r s; do
      [ -z "$s" ] && continue
      grep -qE '^https://(127\.0\.0\.1|localhost|\[::1\]):[0-9]+$' <<<"$s" || deny "project kubeconfig has a non-local server ($s)"
    done <<<"$servers"
  fi
fi

if [ $uses_kubectl -eq 1 ]; then
  if grep -qE -- '--context([=[:space:]]+)' <<<"$cmd"; then
    others=$(grep -oE -- '--context([=[:space:]]+)[^[:space:]]+' <<<"$cmd" | sed -E 's/--context[=[:space:]]+//' | grep -vxE "[\"']?$ctx[\"']?" || true)
    [ -z "$others" ] || deny "--context must be $ctx"
  fi
  grep -qE -- '--(cluster|server|token|user|as|as-group|certificate-authority|client-certificate|client-key)([=[:space:]]|$)' <<<"$cmd" \
    && deny "don't target another cluster, server or user"
  grep -qE 'kubectl[^;&|]*[[:space:]]-s([=[:space:]]|$)' <<<"$cmd" && deny "don't pass -s/--server"
  grep -qE 'kubectl[^;&|]*[[:space:]]config[[:space:]]+(set|set-cluster|set-context|set-credentials|unset|rename-context|delete-context|delete-cluster|delete-user)([[:space:]]|$)' <<<"$cmd" \
    && deny "don't edit kubeconfig entries"
  if grep -qE 'kubectl[^;&|]*[[:space:]]config[[:space:]]+use-context' <<<"$cmd"; then
    grep -qE "use-context[[:space:]]+[\"']?$ctx[\"']?([[:space:]]|$)" <<<"$cmd" || deny "use-context only with $ctx"
  fi
fi

if [ $uses_kind -eq 1 ]; then
  grep -qE -- '--all([[:space:]]|$)' <<<"$cmd" && deny "don't use --all with kind"
  # Every kind invocation must name the kubegame cluster (except `kind get clusters`).
  while IFS= read -r inv; do
    [ -z "$inv" ] && continue
    grep -qE '^kind[[:space:]]+get[[:space:]]+clusters' <<<"$inv" && continue
    grep -qE -- "--name([=[:space:]]+)[\"']?kubegame[\"']?([[:space:]]|$)" <<<"$inv" || deny "kind commands must use --name kubegame"
  done < <(grep -oE "kind[[:space:]]+(create|delete|get|export|load|build)[^;&|]*" <<<"$cmd")
fi

exit 0
