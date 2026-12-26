# Review log: lesson 2, Images and layers

Reviewers get the lesson files, the rendered snapshot
(`src/content/lessons/__rendered__/02-images-and-layers.txt`), the course
world (`src/content/world.ts`), DESIGN, SIMPLIFICATIONS (and STORY plus
lesson 1 for the learner) and the checklist, never the author's
conclusions.

Real-world check: build, history, images, tag and push output come from the
golden-tested Docker simulator (`fixtures/real/docker/`). Round 1 added a
hand capture on Docker 29.10.2, `push-repos.txt`: pushes to two
repositories on one `registry:2`, a second tag in the same repository, and
an unauthenticated push to Docker Hub.

## Round 1

### Technical reviewer: 0 critical, 2 major, 7 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | "Layer already exists" for base layers on the first push to a new repository is likely false: registries check blobs per repository. | Confirmed on real Docker (`push-repos.txt`): a new repository gets every blob `Pushed`; a second tag in the same repository says `Layer already exists`. The sim now scopes "already exists" to the target repository, and uses one shared attestation blob (real Docker pushes the same digest for every image, shown as `Already exists`). Golden test added. Lesson text explains why every line says `Pushed` and what a later push would show. SIMPLIFICATIONS "Push" rewritten (no "Mounted from"). |
| 2 | major | Goal `order` parses COPY text: `COPY package*.json ./` fails, `COPY ./server.js .` fails. | Layers now record which context files they copied (`DockerLayer.copied`). The goal checks the first layer that copied `server.js` comes after the npm layer, and that express got installed. Regression tests for both forms, `npm i`, and wrong orders (`puzzle.test.ts`). |
| 3 | minor | Quoted Hub error unverified; real output differs. | Captured: real Docker 29 prints `Waiting` lines and "push access denied, repository does not exist or may require authorization: server message: insufficient_scope: authorization failed" (exit 1). The sim prints that; the quiz prompt quotes only "push access denied". |
| 4 | minor | Why Docker Hub refuses is vague. | Lesson and fix-push explanation: the name means `docker.io/library/sprout-api`, and `library` is reserved for official images. |
| 5 | minor | Learners may read `theo/sprout-api` as a registry. | One sentence: the first part is a registry only with a dot, a port, or `localhost`. Also notes that "repository" in push output includes the registry. |
| 6 | minor | Glossary "Build cache" ambiguous. | "once a step has changed, that step and every later step run again". |
| 7 | minor | `docker history` lists history entries, not layers; `0B` isn't always settings. | "lists the steps that built an image"; "rows with a size are layers; a `0B` row usually only changed settings". |
| 8 | minor | CMD is the default command. | "the default command a container runs". |
| 9 | minor | Blank line after `docker tag` in the snapshot. | Rendering only: the snapshot prints an empty line for a command with no output; the Transcript shows nothing. No change. |

### Learner reviewer: 1 critical, 4 major, 13 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | critical | Moving `RUN npm install` above `COPY . .` passes every goal, but the image has no express. | Goal now requires express in the image (technical #2); e2e regression `lesson 2 puzzle: moving npm install above COPY . . does not pass`. Brief now says exactly what to change. |
| 2 | major | Lesson 1 promised lesson 2 would explain the pull IDs. | Layers step: the pull's short IDs were layers; pulls skip layers you have. |
| 3 | major | `.` in `COPY` never explained. | "The `.` at the end is where it goes: the working directory, `/app`." |
| 4 | major | `docker images` sizes seem to contradict "stored once". | "(`docker images` still counts them in each image's size.)" |
| 5 | major | `<missing>`, `/bin/sh -c`, the cut-off Node.js row unexplained. | One sentence each in the layers step. |
| 6 | minor | "history lists layers" vs `0B` rows. | Fixed (technical #7). |
| 7 | minor | 7 instructions vs `[1/5]`. | "`EXPOSE` and `CMD` only change settings, so they get no numbered line." |
| 8 | minor | Build output noise. | "`[internal]` and `exporting` lines are Docker's own bookkeeping." |
| 9 | minor | `-q` unexplained. | Explained before the history transcript. |
| 10 | minor | `--omit=dev` unexplained. | Explained. |
| 11 | minor | Extra Pushed lines. | "then two small pieces that aren't layers: the image's settings and a record of how it was built". |
| 12 | minor | A 2.7 s build doesn't feel slow. | "Here npm takes a few seconds; in a real project it can take minutes, on every build." |
| 13 | minor | Kit's line is three sentences. | Two sentences. |
| 14 | minor | Pebble's disk line not tied in. | "builds today: 23. fan: tired". |
| 15 | minor | Brief doesn't say whose machine. | "This terminal is Theo's laptop." |
| 16 | minor | sprout-api never introduced. | "Sproutwise's small API (a Node.js web server on port 8080)". |
| 17 | minor | Quiz never tests the Dockerfile; Q1 repeats the transcript. | New `cmd` question (CMD vs RUN/EXPOSE/FROM); Q1 now changes `package.json` (answer: `COPY package.json .` and everything after). The `latest` question was dropped to stay at 5 (lesson 1 already tests `latest`). |
| 18 | minor | `latest` question wording. | Question dropped (#17). |

Also found while checking screenshots: the monospace font's ligatures drew
BuildKit's `=>` (and `=>` in code) as an arrow. Ligatures are now off
(`font-variant-ligatures: no-contextual`), with a regression check in
`e2e/lesson-02.spec.ts`.

## Round 2

### Technical reviewer: 0 critical, 0 major, 9 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | minor | Not every pull ID is a layer (busybox has one layer plus a non-layer blob). | "the ID with `Pull complete` was its one layer (the other line was a small piece that isn't a layer)". |
| 2 | minor | Login callout too absolute; no SIMPLIFICATIONS entry. | "Most private registries need you to log in…"; new SIMPLIFICATIONS "Team registry login". |
| 3 | minor | "same as last time": the cache keeps entries from many builds. | "the same as in an earlier build"; Kit says "layers from earlier builds". |
| 4 | minor | `pushed` goal passes when the registry holds an older 1.1. | Goal requires the registry 1.1 to have the local 1.1's layers; regression test. |
| 5 | minor | Goals assume `/app`. | Paths come from the image's WORKDIR, server.js is found by its source file; regression test with `WORKDIR /usr/src/app`. |
| 6 | minor | TTY entry contradicts the build output form. | Notes that `docker build` shows BuildKit's terminal frame. |
| 7 | minor | Hub `Waiting` description wrong. | "a subset of the blobs, repeated while it retries". |
| 8 | minor | Cheat sheet says history lists layers. | "List the steps that built an image, newest first, with the size each added." |
| 9 | minor | The second extra push blob is shared, maybe not the build record; "then" implies order. Registry-host rule has no source. | "the image's settings and a bit of build metadata", no "then". Source added: the distribution reference that the `docker image tag` page names as canonical (validator allows it; DECISIONS). |

### Learner reviewer: 0 critical, 2 major, 13 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | Kit's line states the cache rule loosely (the misconception the lesson corrects). | "Docker reuses layers from earlier builds, up to the first step that changed, and Theo's Dockerfile puts the slow step after one that changes all the time." |
| 2 | major | Whose Dockerfile is whose; Theo's is never shown. | Step 1: "how Kit would write the Dockerfile"; step 3 shows Theo's Dockerfile and explains `COPY . .`. |
| 3 | minor | API, port, EXPOSE jargon. | "Sproutwise's API (the server the web app asks for data)"; EXPOSE "listens for connections … documentation only (lesson 3 covers ports)". |
| 4 | minor | npm, working directory undefined. | Both defined. |
| 5 | minor | `.` means three things. | `COPY . .` spelled out in step 3. |
| 6 | minor | CMD not linked to lesson 1. | "unless you give a command after the image name in `docker run`, as in lesson 1". |
| 7 | minor | History paragraph overloaded. | Three-item list with "you can ignore" for `<missing>` and `/bin/sh -c`. |
| 8 | minor | `-q` only shortens transcripts. | "The first line just builds the image quietly". |
| 9 | minor | Diagram base looks like one layer. | Caption: "the base image's layers drawn as one block". |
| 10 | minor | Step 4 opening dense. | Split into "How Docker reads a name" bullets. |
| 11 | minor | "Layer already exists" claimed, never shown. | The registry transcript now pushes 1.0, then 1.1, with `Layer already exists` highlighted. |
| 12 | minor | Pebble's line about builds, but builds are on Theo's laptop. | "waiting for sprout-api 1.1" (Pebble runs it in lesson 3). |
| 13 | minor | Predict prompts ask "first step" but options are sets. | "Which steps run again instead of coming from the cache?" |
| 14 | minor | "version number in package.json" ambiguous. | Quotes the exact `"version"` change. |
| 15 | minor | Brief is one long paragraph. | Not changed: briefs render as one paragraph, and the goal checklist under it already lists the four outcomes in order. |

No critical or major findings remain. Lesson 2 meets the definition of done after round 2.

