# Review log: lesson 3, Running containers

Reviewers get the lesson files, the rendered snapshot
(`src/content/lessons/__rendered__/03-running-containers.txt`), the course
world (`src/content/world.ts`), DESIGN, SIMPLIFICATIONS (and STORY plus
lessons 1–2 for the learner) and the checklist, never the author's
conclusions.

Real-world check: run, ps, logs, stop, rm, the name conflict and curl output
come from the golden-tested Docker simulator (`fixtures/real/docker/`:
`ps.txt`, `stop.txt`, `crash.txt`, `name-conflict.txt`). The technical
reviewer compared the rendered snapshot against those captures and found no
difference a learner would notice.

## Round 1

### Technical reviewer: 0 critical, 1 major, 6 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | "Each container has its own network, and none of its ports are reachable from the machine" is false: unpublished ports on a bridge network are reachable from the host at the container's IP. | "Each container gets its own network address, and by default Docker doesn't open its ports on the machine's own addresses, such as `localhost`." Quiz `port-order`/`no-publish` explanations reworded the same way. |
| 2 | minor | "Docker manages containers on one machine" ignores Swarm mode. | "`docker run` starts containers on one machine"; quiz `pebble-dies` options reworded. |
| 3 | minor | "You won't see `node server.js`" — it's in the command, just truncated. | "The `COMMAND` column is cut short: the full command is `docker-entrypoint.sh node server.js`…" |
| 4 | minor | `Exited (137)` after `docker stop` is never explained. | The `docker stop` bullet explains it; the exit code glossary entry covers forced stops. |
| 5 | minor | Hint 1 says no setting can change (`docker update`, `docker rename` exist). | "A container's ports and environment variables can't be changed after it's created". Same wording in the lesson. |
| 6 | minor | `fix-env` accepts any `API_URL` value. | The check also requires `API_URL=http://pebble:8080`. |
| 7 | minor | `-p 127.0.0.1:8080:8080` passes, but office browsers can't reach it. | New goal helper `publishesToNetwork` (all host addresses only), used for both puzzle goals, with a test. |

### Learner reviewer: 0 critical, 3 major, 10 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | "Port" is never explained. | Step 2 opens with what a port is. |
| 2 | major | Never says a container's settings can't be changed after it starts; `docker rm` on a running container not covered. | "A container's ports and environment variables are set when it's created… replace the container", plus `docker rm` refusing a running container (`docker rm -f`). |
| 3 | major | `curl http://pebble:8080` on Pebble says "Could not resolve host". | Docker machines can have a host name (`DockerOptions.hostname`); curl resolves it as this machine. Lesson 3's puzzle and quiz set `pebble`. Tests in `commands.test.ts`. |
| 4 | minor | Rosa's line doesn't say the club comes to the office. | "The gardening club is coming to the office tonight…" |
| 5 | minor | Why not `localhost` in `API_URL`? | "in a visitor's browser, it means the visitor's own computer." |
| 6 | minor | Where sprout-web came from. | Theo: "I pushed sprout-web 1.0 to our registry…" |
| 7 | minor | Ports step too detailed (stop internals, IPv4/IPv6). | Trimmed both. |
| 8 | minor | docker-entrypoint paragraph is a detour. | Cut to one sentence (see technical 3). |
| 9 | minor | curl explained after its transcript. | Moved before it. |
| 10 | minor | Rosa's win line. | "It shows all three of my plants! The gardening club loves it!" |
| 11 | minor | `fix-env` check too loose. | See technical 6. |
| 12 | minor | Consider a name-conflict quiz question. | Not changed: the conflict is shown and explained in step 3 and is part of the puzzle; the quiz already has 5 questions, each on a different step goal. |
| 13 | minor | Step 4 gives away the 3am power failure before the win scene. | Step 4 now says "If Pebble breaks, from a power cut or a failed disk"; the 3am failure stays in the win scene. |

## Round 2

### Technical reviewer: 0 critical, 0 major, 8 minor, 2 nits

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | minor | curl's refused-connection text is curl 8.5's ("Couldn't"); 8.10+ says "Could not". | Captured real curl 8.14.1 (`fixtures/real/docker/curl-refused.txt`), switched the sim to it with a test, noted the version in SIMPLIFICATIONS. |
| 2 | minor | No callout for foreground `docker run` of a server. | Simplified callout in step 1. |
| 3 | minor | The 10-second stop cause is incomplete (PID 1 ignores SIGTERM). | "sprout-api runs as the container's main process and its code doesn't handle that request, so Linux ignores it". |
| 4 | minor | "a non-zero exit code means an error" contradicts 137. | "An exit code other than 0 means something went wrong: here, 1 is the app reporting an error." |
| 5 | minor | Restart policy sentence blurs the policies. | "…when it exits, or when Docker itself starts again after a reboot, depending on the policy." |
| 6 | minor | Goal label "answers on port 8080" vs the network-only check. | Labels say "reachable from the office network"; the brief says both ports must be reachable from other machines. |
| 7 | minor | The page goal can tick before the final setup, and rejects `curl http://pebble`. | The curl must come after the command that started the current `web`; `pebble` accepted. Tests in `puzzle.test.ts`. |
| 8 | minor | A real browser would need CORS for the page to call the API. | Not changed; recorded in DECISIONS (the course never runs a real browser; the line would distract in lesson 2). |
| 9 | nit | "(1 layer blocks)". | Singular/plural fixed. |
| 10 | nit | `Exited (137)` claimed but not shown. | New transcript: `docker rm` refused, `docker stop`, `docker ps -a` with `Exited (137)` highlighted, `docker rm`. |

### Learner reviewer: 0 critical, 2 major, 10 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | Why both apps must be reachable from the network comes a step too late. | Step 1 opens with how Sproutwise works: the browser loads the page from sprout-web, then the page calls sprout-api. Step 3 points back to it for `API_URL`. |
| 2 | major | The ports step packs in too much (replacing containers, stop, rm, 137). | Ports step keeps only port, `localhost`, curl failing, `-p` and PORTS, in two short transcripts. Replacing, stop and rm moved to step 3 under "Replacing a container". `docker rm -f` dropped from the prose. |
| 3 | minor | `docker stop` claims not shown. | See technical 10. |
| 4 | minor | `localhost` used before it's defined. | Defined in the step's first paragraph. |
| 5 | minor | `sprout-web` not introduced in the hook. | Theo: "sprout-web 1.0, our web page". |
| 6 | minor | `/tcp` unexplained. | "(`tcp` is the kind of network connection; you can ignore it)". |
| 7 | minor | docker-entrypoint detour. | Cut to a parenthesis. |
| 8 | minor | Several names for `docker rm` only in hints. | "`docker rm` and `docker stop` accept several names at once". |
| 9 | minor | fix-env doesn't say it starts on a fresh machine. | "On a fresh machine, …". |
| 10 | minor | No quiz question on stopping and removing. | `crash-ps` (which gave its answer away, finding 12) replaced by `conflict`: what happens when you rerun with `-e` while the stopped `web` exists. |
| 11 | minor | Kit's "look inside running containers" is off. | "Then let's learn to check on containers: what they print, which ports they open, and why one stopped." |
| 12 | minor | `crash-ps` gives away its answer. | Replaced (see 10). |
| — | minor | Puzzle: `curl http://pebble` doesn't tick the goal; "broken containers" unclear. | Both fixed (technical 7; brief now says "Remove Theo's old containers, so `docker ps -a` lists only your new `api` and `web`"). |

