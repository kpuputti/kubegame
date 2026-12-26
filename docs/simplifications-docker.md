# Docker simplifications

Where the simulated Docker Engine (`src/sim/docker/`) and `docker` CLI
(`src/cli/docker/`) differ from real Docker Engine 29.x with BuildKit and the
containerd image store (the setup `fixtures/real/docker/` was captured with).
Each item says what real Docker does, what the sim does, and whether a
learner could notice. To be merged into `docs/SIMPLIFICATIONS.md`.

## Images and registries

- **Image catalogue.** Real: any image on any registry can be pulled. Sim:
  only the base images (node:24-alpine, node:24, python:3.13-slim,
  nginx:1.27/1.28/latest, busybox:1.37/latest, alpine:3.22/latest,
  registry:2) and images a lesson adds. Other names fail with the real
  "pull access denied … may require 'docker login'" error. *Noticeable* if a
  learner tries another image.
- **Base image contents.** Real: full OS filesystems. Sim: a small virtual
  filesystem with the files lessons touch, plus a list of binaries on
  `$PATH`. History, sizes and the node:24-alpine and busybox digests come
  from the real images. *Noticeable* only by listing obscure directories.
- **Image IDs.** Real: with the containerd store the ID is the manifest
  list digest, which changes on every build because the attestation has a
  timestamp. Sim: the same (a new ID per build), but digests are
  deterministic hashes, not real sha256 of content. *Not noticeable.*
- **Base layers pulled during a build.** Real: BuildKit downloads the base
  image layers but does not tag the base image. Sim: the same. Layers count
  as present for the "unpacking" timing.
- **EXTRA column.** Real: `docker images` shows `U` for images used by a
  container. Sim: always empty. *Noticeable* to a careful learner.
- **Push.** Real: pushes every blob, with "Pushed" / "Layer already
  exists" / "Mounted from" lines and real byte counts. Sim: blob list is the
  non-empty layers (top first), then config and attestation; size of the
  manifest list is always 856. *Not noticeable* in normal use.
- **Docker Hub.** Real: `docker push` to Hub works after `docker login`. Sim:
  there is no login; every Hub push is denied with "denied: requested
  access to the resource is denied". *Noticeable*, by design.
- **Local registry storage.** Real: a `registry:2` container keeps data in
  an anonymous volume that survives `docker rm` (as a dangling volume) but
  a new container gets a new empty volume. Sim: removing the registry
  container drops its data; a new registry starts empty. *Not noticeable.*

## Builds

- **Instructions.** Real: all Dockerfile instructions. Sim: FROM, WORKDIR,
  COPY (with globs and `.dockerignore`), ADD (treated like COPY; URLs and
  archive extraction are not modelled), RUN, ENV,
  EXPOSE, CMD, ENTRYPOINT, LABEL, USER, STOPSIGNAL, VOLUME, MAINTAINER.
  ARG, HEALTHCHECK, SHELL, ONBUILD, multi-stage builds and `COPY --from`
  print the kubegame "not supported" message. *Noticeable* if used.
- **RUN commands.** Real: runs any program. Sim: emulates echo, printf,
  true/false, exit, mkdir, touch, rm, cat, ls, cd, `&&`/`||`/`;`, npm
  (install, ci, run, start, test), pip/pip3/`python -m pip`, apk and
  apt-get. Unknown commands succeed silently and add an empty layer.
  *Noticeable* only with commands whose output a learner expects.
- **npm.** Real: resolves the dependency tree from the registry. Sim:
  package counts and sizes come from a table (express = 65 packages);
  `node_modules/<dep>/package.json` is created for direct dependencies.
  Funding lines and the EUSAGE option list are left out. `npm install`
  with no package.json succeeds with "up to date, audited 1 package" and
  writes a lockfile, which is what npm 11 does. *Noticeable* only by
  comparing with real npm output.
- **pip.** Real: installs requirements and their dependencies. Sim:
  installs only the listed packages, one `site-packages/<module>/` each.
  *Noticeable* if a learner counts packages.
- **Timings.** Real: wall-clock. Sim: derived from the work done (e.g.
  `npm install` takes 1 s plus 0.02 s per package). The build advances the
  sim clock by the total.
- **TTY output.** Real: live redrawing progress sized to the terminal.
  Sim: only the final frame, always 80 columns wide. *Noticeable* on wide
  terminals (lines are cut at 80).
- **Error box.** Real and sim both show the last log lines of the failed
  step in the `------` box; the sim keeps the last 10. *Not noticeable.*
- **Unknown flags on build.** The sim uses the docker CLI's exit code 125
  for flag errors; buildx may differ (unverified).

## Containers

- **Processes.** Real: runs the program. Sim: a "program" (configured per
  script by the lesson) decides startup logs, ports it listens on, its HTTP
  response and when it exits. Without one, a heuristic guesses server vs
  one-shot script from the source. *Noticeable* if a learner edits app
  code in ways the program does not model.
- **Node stack traces.** Real: exact frames for the running Node version.
  Sim: a fixed stack for Node v24; line numbers are approximate.
  *Noticeable* only when comparing line numbers.
- **Python output buffering.** Real: Python buffers stdout when not on a
  TTY, so `print` output can appear late in `docker logs`. Sim: output
  appears at once. *Noticeable* rarely.
- **Foreground `docker run` of a long-running server.** Real: the terminal
  stays attached until Ctrl+C. Sim: you get the prompt back with a
  kubegame note telling you to use `docker logs` and `docker stop`.
  *Noticeable*, by design. Short-lived containers (up to 120 s) run to
  completion in the foreground as in real Docker.
- **Interactive containers.** Real: `docker run -it … sh` opens a shell.
  Sim: not supported for shells and REPLs (kubegame message); `-it` with a
  normal command runs it. *Noticeable.*
- **`docker stop`.** Real: stops containers in parallel. Sim: signals all
  of them at once and advances the clock until the last one exits, so the
  timing matches; output order is the order typed. Exit codes on stop:
  processes that ignore SIGTERM as PID 1 (node, python, `sh -c`) get
  SIGKILL after the timeout (137); nginx exits 0; npm start exits 143;
  registry:2 exits 2. *Not noticeable.*
- **Networking.** Real: bridge network, container IPs, DNS between
  containers on user networks. Sim: only host port publishing (`-p`, `-P`)
  for requests from the learner's shell. `docker network` and container to
  container traffic are not supported. *Noticeable* if tried.
- **HTTP.** Real: full HTTP. Sim: GET-style requests from `curl` to
  published ports. nginx serves files from the image's html directory with
  its real 404 page; the page body uses LF line endings in the terminal
  while the access log counts the CRLF bytes nginx really sends.
- **Logs.** Real: stdout and stderr streams with timestamps. Sim: the same
  split, timestamps on the sim clock. `docker logs -f` prints what is
  there and returns. *Noticeable* for `-f`.
- **Container names.** Real and sim both pick `adjective_surname`; the sim
  uses the seeded RNG and a shorter word list.

## Not modelled

`docker exec`, `inspect`, `rmi`, `start`, `restart`, `kill`, `cp`,
`commit`, `volume`, `network`, `compose`, `login`, `system`, `stats` and
other commands print the kubegame "not supported" message. Flags that
change behaviour we do not model (`-v`, `--network`, `--restart`, `-w`,
`-u`, `--platform`, `--build-arg`, …) do the same.
