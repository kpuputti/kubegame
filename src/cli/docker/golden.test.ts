// Golden tests: replay every scenario in fixtures/real/docker in the order
// scripts/capture-fixtures.sh ran them, against one simulated engine, and
// compare each command's output with the real Docker 29 output after
// normalisation. Tables are compared cell by cell (the capture filtered
// rows, so real column widths can include rows we never see).

import { enableDocker } from '../../sim/docker/setup';
import { requestHostPort } from '../../sim/docker/network';
import { createState } from '../../sim/state';
import { advance } from '../../sim/tick';
import type { SimState } from '../../sim/types';
import { appFiles, realFixture } from '../golden/fixtures';
import { normalize, parseFixture, tableCells, type FixtureBlock } from '../golden/normalize';
import { tokenize } from '../tokenize';
import { runDocker } from './index';

const HELLO = appFiles('hello');
const CRASHER = appFiles('crasher');
const HELLO_11 = {
  ...HELLO,
  'server.js': HELLO['server.js']!.replace('hello from the container', 'hello from version 1.1'),
};

/** The capture script keeps only these rows of `docker ps` / `docker images`. */
const CAPTURE_FILTER = /kgfx|busybox|node:24-alpine|registry:2/;

class Session {
  state: SimState;
  private fixtures = new Map<string, FixtureBlock[]>();

  constructor() {
    this.state = enableDocker(createState({ seed: 'golden', files: HELLO }), {
      pulled: ['node:24-alpine', 'busybox:1.37', 'registry:2'],
    });
  }

  sh(command: string): { output: string; exitCode: number } {
    const t = tokenize(command);
    if (!t.ok) throw new Error(t.error);
    const r = runDocker(t.words.slice(1), { state: this.state });
    this.state = r.state;
    return { output: r.output.map((c) => c.text).join('\n'), exitCode: r.exitCode };
  }

  wait(seconds: number): void {
    this.state = advance(this.state, seconds).state;
  }

  setFiles(files: Record<string, string>): void {
    this.state = { ...this.state, files: { ...files } };
  }

  /** Like `docker rmi <ref>`: drop a tag (and the image when nothing else uses it). */
  untag(ref: string): void {
    const docker = this.state.docker!;
    for (const img of docker.images) img.repoTags = img.repoTags.filter((t) => t !== ref);
    docker.images = docker.images.filter((i) => i.repoTags.length > 0);
  }

  curl(port: number, path = '/'): string {
    const r = requestHostPort(this.state, port, path);
    this.state = r.state;
    return r.result.ok ? r.result.body.trim() : `error: ${r.result.error}`;
  }

  /** The next real block of a fixture (consumed in order). */
  next(name: string): FixtureBlock {
    if (!this.fixtures.has(name)) this.fixtures.set(name, parseFixture(realFixture(`docker/${name}`)));
    const block = this.fixtures.get(name)!.shift();
    if (!block) throw new Error(`no more blocks in ${name}`);
    return block;
  }
}

function compareTable(real: string, sim: string, filter: boolean): void {
  const simLines = sim.split('\n');
  const kept = filter ? [simLines[0]!, ...simLines.slice(1).filter((l) => CAPTURE_FILTER.test(l))] : simLines;
  const norm = (rows: string[][]) => rows.map((r) => r.map((c) => normalize(c)));
  expect(norm(tableCells(kept.join('\n')))).toEqual(norm(tableCells(real)));
}

/** BuildKit may print independent steps in any order: compare blocks as a sorted list. */
function buildBlocks(text: string): string[] {
  return normalize(text)
    .split('\n\n')
    .map((b) => b.replace(/^#\d+ /gm, ''))
    .sort();
}

function step(s: Session, fixture: string, opts: { unordered?: boolean } = {}): FixtureBlock {
  const block = s.next(fixture);
  const { output, exitCode } = s.sh(block.command);
  const words = block.command.split(/\s+/);
  const sub = words[1]!;
  const quiet = words.includes('-q');
  if ((sub === 'ps' || sub === 'images' || sub === 'history') && !quiet) {
    compareTable(block.output, output, sub !== 'history');
  } else if (opts.unordered) {
    expect(buildBlocks(output)).toEqual(buildBlocks(block.output));
  } else {
    expect(normalize(output)).toBe(normalize(block.output));
  }
  expect(exitCode, block.command).toBe(block.exitCode);
  return block;
}

function curlNote(block: FixtureBlock): string {
  return block.notes.find((n) => n.startsWith('curl '))!.replace(/^curl \S+ -> /, '');
}

describe('docker golden scenarios (fixtures/real/docker)', () => {
  it('replays the capture script and matches real Docker output', () => {
    const s = new Session();
    // An earlier capture run built the v1.1 sources (so BuildKit had them
    // cached) and created the WORKDIR layer 13 minutes before; then the
    // script's cleanup removed the images.
    s.setFiles(HELLO_11);
    s.sh('docker build --progress=plain -t kgfx-hello:1.1 .');
    s.setFiles(HELLO);
    s.untag('kgfx-hello:1.1');
    s.wait(13 * 60);

    // build
    step(s, 'build');
    step(s, 'build-cached');
    s.setFiles(HELLO_11);
    step(s, 'build-partial', { unordered: true });
    s.setFiles(HELLO);
    step(s, 'build-error');
    step(s, 'images');
    step(s, 'images');
    step(s, 'tag');
    step(s, 'tag');
    step(s, 'history');

    // run
    step(s, 'run');
    s.wait(2);
    const ps = step(s, 'ps');
    expect(s.curl(18089)).toBe(curlNote(ps));
    s.curl(18089, '/orders');
    step(s, 'logs');
    step(s, 'port-conflict');
    step(s, 'port-conflict');
    step(s, 'name-conflict');
    const env = step(s, 'run-env');
    s.wait(2);
    expect(s.curl(18091)).toBe(curlNote(env));
    step(s, 'run-missing');
    step(s, 'stop');
    step(s, 'stop');
    step(s, 'stop');
    step(s, 'rm');
    step(s, 'rm');
    step(s, 'rm');
    step(s, 'rm');

    // crash
    s.setFiles(CRASHER);
    step(s, 'crash');
    step(s, 'crash');
    step(s, 'crash');
    step(s, 'crash');
    s.setFiles(HELLO);

    // registry push/pull
    expect(s.sh('docker run -d -p 15055:5000 --name kgfx-registry registry:2').exitCode).toBe(0);
    s.wait(2);
    step(s, 'push');
    step(s, 'push');
    s.untag('localhost:15055/kgfx-hello:1.0');
    step(s, 'pull');
    step(s, 'pull');
    step(s, 'pull');

    // errors
    step(s, 'errors');
    step(s, 'errors');
    step(s, 'errors');
    step(s, 'errors');
  });

  it('a fresh pull and in-use images match a hand capture (fixtures/real/docker/run-pull.txt)', () => {
    // Captured with busybox:1.36, which the sim doesn't have; busybox:1.37 has the same shape.
    const s = new Session();
    s.untag('busybox:1.37');
    s.state.docker!.contentStore = [];
    const blocks = parseFixture(realFixture('docker/run-pull'));
    const as137 = (t: string) =>
      t.replaceAll('busybox:1.36', 'busybox:1.37').replaceAll('1.36: Pulling', '1.37: Pulling');
    const [run, images, empty] = blocks;
    const r = s.sh(as137(run!.command));
    expect(normalize(r.output)).toBe(normalize(as137(run!.output)));
    // Our busybox:1.37 is the image in use here; the real capture also listed an unused 1.37.
    const imgs = s.sh('docker images busybox').output;
    expect(imgs.split('\n')[1]).toMatch(/^busybox:1\.37 {3}[0-9a-f]{12} {7}6\.14MB {10}1\.9MB {3}U {4}$/);
    expect(images!.output.split('\n')[1]).toMatch(/ {3}U {4}$/);
    expect(s.sh(empty!.command).output).toBe(empty!.output);
  });
  it('pushes to two repositories and to Docker Hub match a hand capture (fixtures/real/docker/push-repos.txt)', () => {
    const s = new Session();
    const blocks = parseFixture(realFixture('docker/push-repos'));
    const app = (name: string, text: string) => ({
      Dockerfile: `FROM node:24-alpine\nWORKDIR /app\nCOPY ${name}.js .\nCMD ["node", "${name}.js"]\n`,
      [`${name}.js`]: `console.log("${text}")\n`,
    });
    const statuses = (out: string) =>
      out
        .split('\n')
        .filter((l) => /^[0-9a-f]{12}: /.test(l))
        .map((l) => l.slice(14))
        .sort();
    expect(s.sh('docker run -d -p 15056:5000 --name kgfx-registry2 registry:2').exitCode).toBe(0);
    s.wait(2);
    s.setFiles(app('a', 'a'));
    s.sh('docker build -q -t localhost:15056/kgfx-a:1.0 .');
    s.setFiles(app('b', 'b 1.0'));
    s.sh('docker build -q -t localhost:15056/kgfx-b:1.0 .');
    const [pushA, pushB, pushB11, tag, hub] = blocks;

    // A new repository: every blob uploads, base layers included.
    const a = s.sh(pushA!.command);
    expect(statuses(a.output)).toEqual(statuses(pushA!.output));
    expect(a.output.split('\n')[0]).toBe(pushA!.output.split('\n')[0]);

    // Another new repository on the same registry: still uploads (real Docker mounted one blob across).
    const b = s.sh(pushB!.command);
    expect(statuses(b.output).length).toBe(statuses(pushB!.output).length);
    expect(statuses(b.output).every((x) => x === 'Pushed')).toBe(true);
    expect(statuses(pushB!.output).every((x) => x === 'Pushed' || x.startsWith('Mounted from'))).toBe(true);

    // A second tag in the same repository: only the changed layer and the config upload.
    s.setFiles(app('b', 'b 1.1'));
    s.sh('docker build -q -t localhost:15056/kgfx-b:1.1 .');
    expect(statuses(s.sh(pushB11!.command).output)).toEqual(statuses(pushB11!.output));

    // Docker Hub without a login.
    expect(s.sh(tag!.command).exitCode).toBe(0);
    const h = s.sh(hub!.command);
    const hubLines = hub!.output.trimEnd().split('\n');
    const simLines = h.output.split('\n');
    expect(simLines[0]).toBe(hubLines[0]);
    expect(simLines.at(-1)).toBe(hubLines.at(-1));
    expect(new Set(simLines.slice(1, -1).map((l) => l.slice(12)))).toEqual(
      new Set(hubLines.slice(1, -1).map((l) => l.slice(12))),
    );
    expect(h.exitCode).toBe(hub!.exitCode);
  });
  it('a pull whose layers are already on the machine says "Already exists" (fixtures/real/docker/pull-existing.txt)', () => {
    const s = new Session();
    const [real] = parseFixture(realFixture('docker/pull-existing'));
    s.setFiles({
      Dockerfile: 'FROM node:24-alpine\nWORKDIR /app\nCOPY a.js .\nCMD ["node", "a.js"]\n',
      'a.js': 'console.log("a")\n',
    });
    expect(s.sh('docker run -d -p 15056:5000 --name kgfx-registry2 registry:2').exitCode).toBe(0);
    s.wait(2);
    s.sh('docker build -q -t localhost:15056/kgfx-a:1.0 .');
    s.sh('docker push localhost:15056/kgfx-a:1.0');
    s.untag('localhost:15056/kgfx-a:1.0');
    const sim = s.sh(real!.command).output;
    const ids = (out: string, status: string) =>
      out
        .split('\n')
        .filter((l) => l.endsWith(`: ${status}`))
        .map((l) => l.slice(0, 12))
        .sort();
    for (const out of [sim, real!.output]) {
      expect(ids(out, 'Already exists')).toEqual(ids(out, 'Pulling fs layer'));
    }
    expect(ids(sim, 'Already exists').length).toBe(ids(real!.output, 'Already exists').length);
    const tail = (out: string) =>
      out
        .split('\n')
        .filter((l) => /^(Digest|Status):/.test(l))
        .map((l) => normalize(l));
    expect(tail(sim)).toEqual(tail(real!.output));
  });
});
