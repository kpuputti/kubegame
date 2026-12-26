# Review: simulator (`src/sim/`), milestone M2 gate

## Round 1 (2026-12-26)

Reviewer: fresh general-purpose subagent with no prior context. Given
`docs/DESIGN.md`, `docs/SIMPLIFICATIONS.md`, the code, the real fixtures and
a checklist (controllers, pod lifecycle, scheduler, node failure, Services,
validation, GC, events, Docker, purity). It checked claims against upstream
Kubernetes source and kubernetes.io docs.

Purity check: clean (no `Date.now`, `Math.random`, DOM or React in `src/sim/`).

| # | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | Finished Deployment lost `NewReplicaSetAvailable` on any later availability dip and could time out outside a rollout. | Fixed: `syncRolloutStatus` port, skips finished rollouts (`isCompleteDeployment`). Test: workloads.test.ts. |
| 2 | major | Recreate Deployment always `Available=True` (maxUnavailable = desired). | Fixed: MaxUnavailable/MaxSurge are 0 for Recreate. Test added. |
| 3 | major | Proportional scaling missing although SIMPLIFICATIONS claimed it. | Fixed: `isScalingEvent` + `scale()` port with desired/max-replicas annotations. Test reproduces the kubernetes.io docs example (8+5 → 11+7). |
| 4 | major | `command`/`args` ignored for nginx images. | Fixed: nginx is a shell image; `nginx …` keeps the server; other commands are interpreted. Typos still run as long-running processes: documented in SIMPLIFICATIONS. |
| 5 | major | Unresolvable named `targetPort` gave Endpoints with port `NaN`. | Fixed: per-pod port resolution, unresolved ports skipped, subsets grouped by port set. Test added. |
| 6 | minor | Paused Deployment conditions wrong; no `DeploymentResumed`. | Fixed: `checkPausedConditions` port. Test added. |
| 7 | minor | `Adopted`/`Released` Events don't exist upstream. | Fixed: reasoning-log entries only. Test added. |
| 8 | minor | Scheduler reported only the first missing resource. | Fixed: all NodeResourcesFit reasons kept. Test added. |
| 9 | minor | `TaintManagerEviction` source should be `taint-eviction-controller`. | Fixed. Test added. |
| 10 | minor | EndpointSlices dropped terminating pods. | Fixed: kept with `ready=false, terminating=true`. Test added. |
| 11 | minor | Scale-down ranking incomplete. | Fixed: full `ActivePodsWithRanks` order with deletion cost, doubled-up and log-bucket ready time. Tests added. |
| 12 | minor | `kubectl delete --grace-period=0` without `--force` deleted instantly. | Fixed: converted to 1 like kubectl. |
| U1 | unverified | `ErrImageNeverPull` emits no events. | Not changed (reviewer could not confirm the event set; `imagePullPolicy: Never` isn't used in lessons). |
| U2 | unverified | Recreate with `rollingUpdate` accepted. | Fixed: `Forbidden: may not be specified when strategy \`type\` is 'Recreate'` (upstream `ValidateDeploymentStrategy`). Test added. |
| U3 | unverified | Rollback doesn't add `revision-history`. | Not changed; documented in SIMPLIFICATIONS. |
| U4 | unverified | `$(VAR)` in command/args not expanded. | Fixed (documented Kubernetes behaviour). Test added. |
| U5 | unverified | Docker RUN cache key ignores `USER`. | Not changed; lessons don't switch USER between RUN steps. |

Golden tests (56) and all unit tests pass after the fixes.
