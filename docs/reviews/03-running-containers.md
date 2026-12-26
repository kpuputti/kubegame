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
