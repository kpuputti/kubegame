# Review log: lesson 1, It works on my laptop

Reviewers get the lesson files, the rendered snapshot
(`src/content/lessons/__rendered__/01-works-on-my-laptop.txt`), DESIGN,
SIMPLIFICATIONS (and STORY for the learner) and the checklist, never the
author's conclusions.

Real-world check: Docker commands and output come from the golden-tested
Docker simulator (`fixtures/real/docker/`). Round 1 added two hand captures
on Docker 29.10.2: `run-pull.txt` (fresh pull, `U` in EXTRA, empty listing)
and `pull-fresh.txt` (multi-layer pull order).

## Round 1

### Technical reviewer: 0 critical, 0 major, 9 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | minor | Step 1 says the script needs packages and files it doesn't use. | The list is now what "a program usually" needs; `remind.js` needs only the Node.js runtime. |
| 2 | minor | Rosa's "wall of red text" contradicts "no Node.js" (that gives one "command not found" line). | Rosa now says it "just said command not found"; Theo lists Node.js and packages. |
| 3 | minor | `node remind.js` answers with the kubegame message, not a shell's. | Brief: "the shell doesn't know the `node` command (try `node remind.js`)". The kubegame message says exactly that, so no fake shell output is added. |
| 4 | minor | "Copy it to any machine" ignores CPU architecture. | "you can copy it to other machines"; quiz says "other machines with Docker". |
| 5 | minor | Tag definition breaks for registries with a port. | "after the last colon"; also says latest is the default. |
| 6 | minor | `busybox` is the repository. | "the image's name (its **repository**)". |
| 7 | minor | Docker Desktop VM claim under-sourced; nothing for Windows. | Added the WSL 2 backend page. |
| 8 | minor | Real `docker images` shows `U` for an image a container uses; empty listing unverified. | Checked on real Docker 29.10.2: `U` appears for stopped containers too, and the empty listing pads the ID column to 12. Both now in the sim, golden-tested (`run-pull.txt`); SIMPLIFICATIONS updated. |
| 9 | minor | Fresh pull output not backed by a fixture. | Captured: real pulls print `Pulling fs layer` / `Download complete` / `Pull complete` per layer plus blob lines. The sim now prints them (fixed order, documented in SIMPLIFICATIONS); golden test on `run-pull.txt`. |
| – | extra | "start it again by name" uses an untaught idea. | Dropped. |
| – | extra | `list` goal rejects `docker container ps -a`, `-aq`. | Regex accepts the `container ls/list/ps` forms and any short-flag cluster with `a`. |

### Learner reviewer: 0 critical, 5 major, 13 minor

| # | Sev | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | major | Docker never introduced. | Sentence in step 2: what Docker is, that it must be installed, that Rosa's laptop has it; glossary term; Docker Hub glossed. |
| 2 | major | Transcript 2 looks like a continuation (same IDs, re-pull). | Step 2 says each example starts on a fresh machine; transcript 2 and its view use another seed, so names and IDs differ. |
| 3 | major | `fix-name` needs the tag rule, which is never taught. | Step 3 teaches "no tag means latest"; the prompt names the repository, tag and registry. |
| 4 | major | Step 2 overloaded. | Virtual machines moved to a fourth step. |
| 5 | major | No closing win the characters notice. | New shared `win` lines on puzzles, shown in the "Puzzle solved" dialog; the validator requires them. Lesson 1: Rosa and Theo react; lesson 6 got one too. |
| 6 | minor | Kit's line says "in a container". | "pack all of it with the script into an image, and run that as a container". |
| 7 | minor | Environment variables unexplained. | Glossed with an example. |
| 8 | minor | busybox unexplained. | "a tiny image with basic command-line tools". |
| 9 | minor | Pull output lines unexplained. | One sentence: progress per piece (lesson 2), Digest is a checksum. |
| 10 | minor | `docker images` columns unexplained. | Ignore sizes for now; `U` means a container uses the image. |
| 11 | minor | Truncated COMMAND unexplained. | Mentioned. |
| 12 | minor | `node remind.js` message reads like a game limit. | Brief reworded (technical #3). |
| 13 | minor | Sproutwise not introduced. | Rosa names it in the hook. |
| 14 | minor | `list` goal silently needs both runs first. | Label: "After both runs, list all containers…". |
| 15 | minor | Correct option longest. | All four options now start "The script, plus …" with similar length. |
| 16 | minor | "start it again by name" untaught. | Dropped. |
| 17 | minor | "changes stay in that container" has no example. | Kept as is: true, short, and lesson 3 runs containers side by side; an example would lengthen the lesson. |
| 18 | minor | "own view of processes and network" abstract. | Example added: it sees only its own processes. |

Also found while checking screenshots: lesson prose styles restyled the
Docker diagram's headings and lists (fixed with `:where(.prose)`, regression
check in `e2e/lesson-01.spec.ts`); the image size in the diagram now matches
`docker images` DISK USAGE; quiz fix output glued lines together (fixed,
regression test in `src/lessons/scenario.test.ts`).
