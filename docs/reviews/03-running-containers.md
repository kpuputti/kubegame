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

## Round 3

### Technical reviewer: 0 critical, 2 major, 5 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | The foreground-run callout says Ctrl+C ends it, but Ctrl+C sends SIGINT, which sprout-api (PID 1, no handler) ignores. | Callout: "Real Docker keeps your terminal attached to the container's output until the container stops." SIMPLIFICATIONS updated with the Ctrl+C detail. |
| 2 | major | "Docker never removes a container for you" is false (`--rm`). | "Docker doesn't remove the stopped `web` unless you ask (`docker rm`)." |
| 3 | minor | CORS gap logged only as a decision. | SIMPLIFICATIONS row "Browsers and CORS". |
| 4 | minor | `publishesToNetwork` ignores the protocol (`/udp` passes). | Requires TCP; test added. |
| 5 | minor | Renaming also frees a name. | "until you remove (or rename) it", in the lesson and the quiz. |
| 6 | minor | Port 80 is the default for `http://`, not all web pages. | "the default port for `http://` addresses". |
| 7 | minor | The sim adds a trailing newline to curl bodies. | Noted in SIMPLIFICATIONS (HTTP). |

### Learner reviewer: 0 critical, 2 major, 13 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | "When a container stops by itself" still teaches about eleven ideas. | Steps regrouped (still four): "Servers and ports" (servers, `-d`, logs, ports, `-p`), "Why web stopped" (crash, exit code, logs, why `API_URL` and why not `localhost`, `-e`), "Replacing a container" (Conflict, `rm`, `stop`, 137), and the Pebble step. |
| 2 | major | The `docker stop` reason uses untaught ideas (main process, signals). | "sprout-api doesn't react to that request, so after 10 seconds Docker forces it to stop. `Exited (137)` means it was forced, not that it failed." |
| 3 | minor | "Port" used before it's explained. | Defined in step 1 before the logs mention port 8080. |
| 4 | minor | Kit's "which ports they open" contradicts the lesson. | "which ports they listen on". |
| 5 | minor | Exit code rules contradict each other. | "usually means something went wrong". |
| 6 | minor | `localhost` called an address right after being called a name. | "Docker doesn't make the container's ports available on the machine's own addresses. `localhost` is the name a machine uses for itself…" |
| 7 | minor | `0.0.0.0` and `[::]` unexplained. | "both mean 'all of this machine's addresses'… one rule shown twice". |
| 8 | minor | The browser paragraph is far from where it's needed. | Step 1 keeps one line about the two apps; the browser explanation moved into "Why web stopped", next to `API_URL`. |
| 9 | minor | Empty PORTS for the stopped `web` unexplained. | "(with an empty `PORTS` column, because a stopped container holds no ports)". |
| 10 | minor | The reachability sentence in the brief suggests an extra step. | "(publishing with `-p` as in the lesson does that)". |
| 11 | minor | The brief is one dense paragraph. | Not changed: briefs render as one paragraph, and the goal checklist lists the four outcomes. |
| 12 | minor | fix-env may look like an old `web` is in the way. | "Your fixed command also runs on a fresh machine, so no old `web` is in the way." |
| 13 | minor | No question asks how to find why a container stopped. | Not changed: the quiz is at its maximum of 5 questions, each on a different step, and the puzzle starts with exactly this diagnosis (hint 1: `docker ps -a`, `docker logs web`). |
| 14 | minor | Restart policy sentence heavy. | "can make Docker start a container again when it stops, or after Pebble reboots." |
| 15 | minor | Rosa sees plants the learner's curl doesn't show. | "(`curl` only fetches the page. In a browser, the page would then fetch the plants from `API_URL`.)" |

Round 3 is the last round allowed by the definition of done. Every critical and major finding from all three rounds is fixed; the two minor findings left unchanged have their reasons above. Nothing goes to BLOCKED.md.

