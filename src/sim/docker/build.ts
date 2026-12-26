// `docker build`: runs a Dockerfile against the build context (state.files)
// the way BuildKit does, producing a report the CLI renders as plain or TTY
// progress. Layer-producing steps (FROM, WORKDIR, COPY/ADD, RUN) are
// numbered; ENV/EXPOSE/CMD/ENTRYPOINT/LABEL/USER only change metadata.
// A step is CACHED when its cache key (parent key + instruction + copied
// content / env) was built before; a changed step changes every later key.

import { hashString } from '../rng';
import type { SimState } from '../types';
import { parseDockerfile, parseKeyValues, type BuildWarning, type Instruction } from './dockerfile';
import { basename, byteLength, dirname, hasGlob, isDir, matchPath, mkdir, normPath, resolvePath } from './fs';
import { digestOf } from './hash';
import { addImage, findLocalImage } from './localImages';
import { parseRef } from './refs';
import { copyLayerSize, runCommand } from './runStep';
import { envToVars, expandTemplate } from './template';
import type { DockerFs, DockerImage, DockerImageConfig, DockerLayer, RegistryImage } from './types';
import { buildkitSize } from './units';

export interface BuildOptions {
  /** -t values as typed. */
  tags: string[];
  /** -f path relative to the working directory (default: <context>/Dockerfile). */
  file?: string;
  /** Context directory as typed ("." or "app"). */
  context: string;
  noCache?: boolean;
}

export interface BuildSub {
  text: string;
  /** Shown as "<text> 0.1s done" (plain) when set, else "<text> done". */
  seconds?: number;
}

export interface BuildVertex {
  name: string;
  status: 'done' | 'cached' | 'error';
  seconds: number;
  subs: BuildSub[];
  /** RUN output (plain mode prints it with timestamps). */
  logs: { at: number; text: string }[];
  /** "process \"/bin/sh -c npm ci\" did not complete successfully: exit code: 1" */
  error?: string;
}

export interface BuildReport {
  ok: boolean;
  vertices: BuildVertex[];
  warnings: BuildWarning[];
  /** Everything after "ERROR: " on the last line, e.g. "failed to build: failed to solve: ...". */
  error?: string;
  /** Index into `vertices` of the step that failed (for the "------ > [4/5] RUN ...:" box). */
  failedVertex?: number;
  /** Dockerfile lines (1-based, inclusive) to mark in the error excerpt. */
  errorLines?: [number, number];
  dockerfileName: string;
  dockerfileText: string;
  /** Set when the Dockerfile uses something the simulator doesn't implement. */
  unsupported?: string;
  image?: DockerImage;
  totalSeconds: number;
  /** Vertices BuildKit knew about (the TTY "(n/total)" counter). */
  totalVertices: number;
}

interface Base {
  ref: string;
  full: string;
  digest: string;
  layers: DockerLayer[];
  config: DockerImageConfig;
  behaviour: DockerImage['behaviour'];
  fs: DockerFs;
  binaries: string[];
}

const LAYER_STEPS = new Set(['FROM', 'WORKDIR', 'COPY', 'ADD', 'RUN']);
const META_STEPS = new Set([
  'ENV',
  'EXPOSE',
  'CMD',
  'ENTRYPOINT',
  'LABEL',
  'USER',
  'STOPSIGNAL',
  'VOLUME',
  'MAINTAINER',
]);
const UNSUPPORTED = new Set(['ARG', 'HEALTHCHECK', 'SHELL', 'ONBUILD']);

/** Context files (relative to the context dir), honouring .dockerignore. */
export function contextFiles(files: Record<string, string>, context: string): Record<string, string> {
  const dir = normPath(context);
  const prefix = dir === '' ? '' : `${dir}/`;
  const all: Record<string, string> = {};
  for (const [path, content] of Object.entries(files)) {
    const n = normPath(path);
    if (prefix && !n.startsWith(prefix)) continue;
    all[n.slice(prefix.length)] = content;
  }
  const ignore = all['.dockerignore'];
  if (ignore === undefined) return all;
  const patterns = ignore
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  const out: Record<string, string> = {};
  for (const [path, content] of Object.entries(all)) {
    let ignored = false;
    for (const raw of patterns) {
      const negate = raw.startsWith('!');
      const pat = normPath(negate ? raw.slice(1) : raw);
      const segs = path.split('/');
      const hit = segs.some((_, i) => matchPath(pat, segs.slice(0, i + 1).join('/')));
      if (hit) ignored = !negate;
    }
    if (!ignored) out[path] = content;
  }
  return out;
}

function quoteArgv(argv: string[]): string {
  return `[${argv.map((a) => JSON.stringify(a)).join(' ')}]`;
}

function failReport(r: BuildReport, error: string): BuildReport {
  return { ...r, ok: false, error };
}

export function buildImage(state: SimState, opts: BuildOptions): BuildReport {
  const docker = state.docker!;
  docker.seq += 1;
  const seq = docker.seq;
  const contextDir = normPath(opts.context);
  const inContext = (name: string) => (contextDir === '' ? name : `${contextDir}/${name}`);
  const dockerfilePath = opts.file !== undefined ? normPath(opts.file) : inContext('Dockerfile');
  const dockerfileName = basename(dockerfilePath);
  const report: BuildReport = {
    ok: false,
    vertices: [],
    warnings: [],
    dockerfileName,
    dockerfileText: '',
    totalSeconds: 0,
    totalVertices: 0,
  };

  // -t validation happens before anything is sent to BuildKit.
  const tags: string[] = [];
  for (const t of opts.tags) {
    const p = parseRef(t);
    if (!p.ok) {
      const why = /lowercase/.test(p.error)
        ? 'repository name must be lowercase'
        : 'invalid reference format';
      return failReport(report, `failed to build: invalid tag "${t}": ${why}`);
    }
    tags.push(p.value.ref);
  }
  const contextExists =
    contextDir === '' || Object.keys(state.files).some((f) => normPath(f).startsWith(`${contextDir}/`));
  if (!contextExists)
    return failReport(report, `failed to build: unable to prepare context: path "${opts.context}" not found`);

  const text = state.files[dockerfilePath];
  const defVertex: BuildVertex = {
    name: `[internal] load build definition from ${dockerfileName}`,
    status: 'done',
    seconds: 0,
    subs: [{ text: `transferring dockerfile: ${buildkitSize(text === undefined ? 2 : byteLength(text))}` }],
    logs: [],
  };
  report.vertices.push(defVertex);
  report.totalVertices = 1;
  if (text === undefined) {
    return failReport(
      report,
      `failed to build: failed to solve: failed to read dockerfile: open ${dockerfileName}: no such file or directory`,
    );
  }
  report.dockerfileText = text;
  const parsed = parseDockerfile(text);
  if (!parsed.ok) {
    if (parsed.error.line > 0) report.errorLines = [parsed.error.line, parsed.error.line];
    return failReport(report, `failed to build: failed to solve: ${parsed.error.message}`);
  }
  report.warnings = parsed.warnings;
  const instrs = parsed.instructions;
  const unsupported = instrs.find((i) => UNSUPPORTED.has(i.name));
  if (unsupported) return { ...report, unsupported: `the ${unsupported.name} instruction` };
  if (instrs.filter((i) => i.name === 'FROM').length > 1)
    return { ...report, unsupported: 'multi-stage builds' };
  if (instrs[0]!.name !== 'FROM') {
    report.errorLines = [instrs[0]!.line, instrs[0]!.line];
    return failReport(report, 'failed to build: failed to solve: no build stage in current context');
  }
  if (instrs.some((i) => (i.name === 'COPY' || i.name === 'ADD') && /--from[= ]/.test(i.args))) {
    return { ...report, unsupported: 'COPY --from (multi-stage builds)' };
  }

  // ---- FROM: resolve the base image ----
  const fromInstr = instrs[0]!;
  const fromRefText = fromInstr.args.split(/\s+/)[0]!;
  const fromRef = parseRef(fromRefText);
  if (!fromRef.ok) {
    report.errorLines = [fromInstr.line, fromInstr.line];
    return failReport(
      report,
      `failed to build: failed to solve: failed to parse stage name "${fromRefText}": ${fromRef.error}`,
    );
  }
  const fr = fromRef.value;
  const metaVertex: BuildVertex = {
    name: `[internal] load metadata for ${fr.full}`,
    status: 'done',
    seconds: 0,
    subs: [],
    logs: [],
  };
  report.vertices.push(metaVertex);
  const base = resolveBase(state, fr.ref, fr.full);
  if (!base.ok) {
    metaVertex.status = 'error';
    metaVertex.error = base.vertexError;
    report.failedVertex = report.vertices.length - 1;
    report.errorLines = [fromInstr.line, fromInstr.line];
    report.totalVertices = report.vertices.length;
    return failReport(
      report,
      `failed to build: failed to solve: ${fromRefText}: failed to resolve source metadata for ${fr.full}: ${base.summary}`,
    );
  }
  const b = base.value;
  const baseInStore = b.layers.every((l) => l.empty || docker.contentStore.includes(l.id));
  if (!baseInStore) metaVertex.seconds = 0.8;

  const ignoreText = state.files[inContext('.dockerignore')];
  report.vertices.push({
    name: '[internal] load .dockerignore',
    status: 'done',
    seconds: 0,
    subs: [
      {
        text: `transferring context: ${buildkitSize(ignoreText === undefined ? 2 : byteLength(ignoreText))}`,
      },
    ],
    logs: [],
  });

  const ctxFiles = contextFiles(state.files, contextDir);
  const usesContext = instrs.some((i) => i.name === 'COPY' || i.name === 'ADD');
  if (usesContext) {
    let bytes = 2;
    const snapshot: Record<string, number> = {};
    for (const [path, content] of Object.entries(ctxFiles)) {
      const h = hashString(content);
      snapshot[path] = h;
      bytes += 20 + (docker.lastContext[path] === h ? 0 : byteLength(content));
    }
    docker.lastContext = snapshot;
    report.vertices.push({
      name: '[internal] load build context',
      status: 'done',
      seconds: 0,
      subs: [{ text: `transferring context: ${buildkitSize(bytes)}` }],
      logs: [],
    });
  }

  const layerInstrs = instrs.filter((i) => LAYER_STEPS.has(i.name));
  const total = layerInstrs.length;
  // Vertices: the internal ones so far, one per layer step, plus exporting.
  report.totalVertices = report.vertices.length + total + 1;

  const fromVertex: BuildVertex = {
    name: `[1/${total}] FROM ${fr.full}@sha256:${b.digest}`,
    status: 'done',
    seconds: 0,
    subs: [{ text: `resolve ${fr.full}@sha256:${b.digest}` }],
    logs: [],
  };
  if (!baseInStore) {
    let t = 0;
    for (const l of b.layers.filter((x) => !x.empty)) {
      if (docker.contentStore.includes(l.id)) continue;
      const dl = Math.max(0.1, Math.round((l.compressedBytes / 25_000_000) * 10) / 10);
      const size = buildkitSize(l.compressedBytes);
      fromVertex.subs.push({ text: `sha256:${l.id} ${size} / ${size}`, seconds: dl });
      fromVertex.subs.push({ text: `extracting sha256:${l.id}`, seconds: 0.1 });
      t += dl + 0.1;
      docker.contentStore.push(l.id);
    }
    fromVertex.seconds = Math.round(t * 10) / 10;
  } else if (total === 1) {
    fromVertex.status = 'cached';
  }
  report.vertices.push(fromVertex);

  // ---- the steps ----
  const fs: DockerFs = structuredClone(b.fs);
  const config: DockerImageConfig = structuredClone(b.config);
  const layers: DockerLayer[] = structuredClone(b.layers);
  let parentKey = `from|${b.digest}`;
  let step = 1;
  let cmdSet = false;
  let builtSomething = false;
  let allCachedSoFar = true;
  const now = state.time;

  const meta = (createdBy: string) =>
    layers.push({
      id: digestOf(`meta|${parentKey}|${createdBy}`),
      createdBy,
      sizeBytes: 0,
      compressedBytes: 0,
      created: now,
      empty: true,
    });

  for (const instr of instrs.slice(1)) {
    const env = envToVars(config.env);
    if (META_STEPS.has(instr.name)) {
      applyMeta(
        instr,
        config,
        env,
        meta,
        () => {
          cmdSet = true;
        },
        cmdSet,
      );
      continue;
    }
    step += 1;
    const name = `[${step}/${total}] ${instr.display}`;
    const vertex: BuildVertex = { name, status: 'done', seconds: 0, subs: [], logs: [] };
    report.vertices.push(vertex);
    let key: string;
    let createdBy: string;
    let size: number;
    let compressed: number;
    let copiedFrom: string[] | undefined;
    if (instr.name === 'WORKDIR') {
      const dir = resolvePath(config.workdir || '/', expandTemplate(instr.args.trim(), env));
      config.workdir = dir;
      mkdir(fs, dir);
      key = digestOf(`${parentKey}|WORKDIR ${dir}`);
      createdBy = `WORKDIR ${dir}`;
      size = 8192;
      compressed = 93;
    } else if (instr.name === 'COPY' || instr.name === 'ADD') {
      const copied = copyStep(instr, ctxFiles, fs, config.workdir || '/', env);
      if (!copied.ok) {
        vertex.status = 'error';
        vertex.error = copied.vertexError;
        report.failedVertex = report.vertices.length - 1;
        report.errorLines = instrLines(instr, text);
        return failReport(report, `failed to build: failed to solve: ${copied.summary}`);
      }
      key = digestOf(`${parentKey}|${instr.display}|${copied.value.hash}`);
      createdBy = `${instr.name} ${instr.args} # buildkit`;
      ({ size, compressed } = copyLayerSize(copied.value.contents));
      copiedFrom = [...new Set(copied.value.from)].sort();
    } else {
      // RUN
      const script = instr.json ? instr.json.join(' ') : instr.args;
      const shown = instr.json ? instr.json.join(' ') : `/bin/sh -c ${instr.args}`;
      key = digestOf(`${parentKey}|RUN ${script}|${config.env.join('\n')}|${config.workdir}`);
      createdBy = instr.json ? `RUN ${script} # buildkit` : `RUN /bin/sh -c ${instr.args} # buildkit`;
      const outcome = runCommand(script, {
        fs,
        workdir: config.workdir || '/',
        env,
        gnu: b.binaries.includes('bash'),
        npmPackages: docker.npmPackages,
        time: now,
      });
      const cachedEntry = !opts.noCache ? docker.buildCache[key] : undefined;
      if (outcome.exitCode !== 0 && !cachedEntry) {
        vertex.status = 'error';
        vertex.logs = outcome.output;
        vertex.seconds = outcome.durationSeconds;
        vertex.error = `process "${shown}" did not complete successfully: exit code: ${outcome.exitCode}`;
        report.failedVertex = report.vertices.length - 1;
        report.errorLines = instrLines(instr, text);
        return failReport(report, `failed to build: failed to solve: ${vertex.error}`);
      }
      vertex.logs = outcome.output;
      vertex.seconds = outcome.durationSeconds;
      size = outcome.sizeBytes;
      compressed = outcome.compressedBytes;
    }
    const quirkCached = opts.noCache && instr.name === 'WORKDIR' && allCachedSoFar;
    const entry = !opts.noCache || quirkCached ? docker.buildCache[key] : undefined;
    let layer: DockerLayer;
    if (entry) {
      vertex.status = 'cached';
      vertex.logs = [];
      vertex.seconds = 0;
      layer = {
        id: entry.layerId,
        createdBy,
        sizeBytes: entry.sizeBytes,
        compressedBytes: entry.compressedBytes,
        created: entry.created,
        empty: false,
        cacheKey: key,
        ...(copiedFrom ? { copied: copiedFrom } : {}),
      };
    } else {
      allCachedSoFar = false;
      builtSomething = true;
      const layerId = digestOf(`layer|${key}${instr.name === 'RUN' ? `|${seq}` : ''}`);
      docker.buildCache[key] = { layerId, created: now, sizeBytes: size, compressedBytes: compressed };
      layer = {
        id: layerId,
        createdBy,
        sizeBytes: size,
        compressedBytes: compressed,
        created: now,
        empty: false,
        cacheKey: key,
        ...(copiedFrom ? { copied: copiedFrom } : {}),
      };
      if (!docker.contentStore.includes(layerId)) docker.contentStore.push(layerId);
    }
    layers.push(layer);
    parentKey = key;
  }

  // ---- export ----
  const configDigest = digestOf(
    `config|${JSON.stringify(config)}|${layers
      .filter((l) => !l.empty)
      .map((l) => l.id)
      .join(',')}`,
  );
  const manifestDigest = digestOf(`manifest|${configDigest}`);
  const imageId = digestOf(`index|${configDigest}|${seq}`);
  const attestation = digestOf(`attestation|${imageId}`);
  // Layers no local image has yet must be unpacked into snapshots.
  const unpack = layers.some(
    (l) => !l.empty && !docker.images.some((i) => i.layers.some((x) => x.id === l.id)),
  );
  const exportVertex: BuildVertex = {
    name: 'exporting to image',
    status: 'done',
    seconds: builtSomething || unpack ? 0.1 : 0,
    subs: [
      builtSomething ? { text: 'exporting layers', seconds: 0.1 } : { text: 'exporting layers' },
      { text: `exporting manifest sha256:${manifestDigest}` },
      { text: `exporting config sha256:${configDigest}` },
      { text: `exporting attestation manifest sha256:${attestation}` },
      { text: `exporting manifest list sha256:${imageId}` },
    ],
    logs: [],
  };
  const names = tags.length > 0 ? tags.map(fullName) : [`moby-dangling@sha256:${imageId}`];
  for (const n of names) {
    exportVertex.subs.push({ text: `naming to ${n}` });
    exportVertex.subs.push(
      unpack ? { text: `unpacking to ${n}`, seconds: 0 } : { text: `unpacking to ${n}` },
    );
  }
  report.vertices.push(exportVertex);

  const image: DockerImage = {
    id: imageId,
    repoTags: tags,
    layers,
    config,
    created: now,
    behaviour: b.behaviour,
    fs,
    binaries: b.binaries,
    configDigest,
    base: { ref: fromRefText, layers: b.layers.length },
  };
  report.image = addImage(docker, image);
  report.ok = true;
  report.totalSeconds = Math.round((report.vertices.reduce((s, v) => s + v.seconds, 0) + 0.1) * 10) / 10;
  return report;
}

function fullName(ref: string): string {
  const p = parseRef(ref);
  return p.ok ? p.value.full : ref;
}

/** First and last Dockerfile line of an instruction (continuations included). */
function instrLines(instr: Instruction, text: string): [number, number] {
  const lines = text.split(/\r?\n/);
  let end = instr.line;
  while (end <= lines.length && /\\\s*$/.test(lines[end - 1] ?? '')) end++;
  return [instr.line, Math.min(end, lines.length)];
}

type BaseResult = { ok: true; value: Base } | { ok: false; vertexError: string; summary: string };

function resolveBase(state: SimState, ref: string, full: string): BaseResult {
  const docker = state.docker!;
  const local = findLocalImage(docker, ref);
  const reg: RegistryImage | DockerImage | undefined = docker.registry[ref] ?? local;
  if (!reg) {
    const repo = ref.slice(0, ref.lastIndexOf(':'));
    const repoExists = Object.keys(docker.registry).some((k) => k.startsWith(`${repo}:`));
    if (repoExists || !full.startsWith('docker.io/')) {
      return { ok: false, vertexError: `${full}: not found`, summary: `${full}: not found` };
    }
    const msg =
      'pull access denied, repository does not exist or may require authorization: server message: insufficient_scope: authorization failed';
    return { ok: false, vertexError: msg, summary: msg };
  }
  const source = local ?? reg;
  const digest = 'digest' in source ? source.digest : source.id;
  return {
    ok: true,
    value: {
      ref,
      full,
      digest,
      layers: source.layers,
      config: source.config,
      behaviour: source.behaviour,
      fs: source.fs,
      binaries: source.binaries,
    },
  };
}

function applyMeta(
  instr: Instruction,
  config: DockerImageConfig,
  env: Record<string, string>,
  meta: (createdBy: string) => void,
  markCmd: () => void,
  cmdSet: boolean,
): void {
  switch (instr.name) {
    case 'ENV': {
      const pairs = parseKeyValues(instr.args).map(([k, v]) => [k, expandTemplate(v, env)] as const);
      for (const [k, v] of pairs) {
        config.env = config.env.filter((e) => e.split('=')[0] !== k);
        config.env.push(`${k}=${v}`);
        env[k] = v;
      }
      meta(`ENV ${pairs.map(([k, v]) => `${k}=${v}`).join(' ')}`);
      return;
    }
    case 'EXPOSE': {
      const ports = instr.args
        .split(/\s+/)
        .filter(Boolean)
        .map((p) => expandTemplate(p, env))
        .map((p) => (p.includes('/') ? p.toLowerCase() : `${p}/tcp`));
      for (const p of ports) if (!config.exposedPorts.includes(p)) config.exposedPorts.push(p);
      meta(`EXPOSE ${ports.join(' ')}`);
      return;
    }
    case 'CMD': {
      config.cmd = instr.json ?? ['/bin/sh', '-c', instr.args];
      markCmd();
      meta(`CMD ${quoteArgv(config.cmd)}`);
      return;
    }
    case 'ENTRYPOINT': {
      config.entrypoint = instr.json ?? ['/bin/sh', '-c', instr.args];
      // Setting ENTRYPOINT resets a CMD inherited from the base image.
      if (!cmdSet) delete config.cmd;
      meta(`ENTRYPOINT ${quoteArgv(config.entrypoint)}`);
      return;
    }
    case 'LABEL': {
      const pairs = parseKeyValues(instr.args);
      config.labels = { ...config.labels, ...Object.fromEntries(pairs) };
      meta(`LABEL ${pairs.map(([k, v]) => `${k}=${v}`).join(' ')}`);
      return;
    }
    case 'USER':
      config.user = instr.args.trim();
      meta(`USER ${config.user}`);
      return;
    case 'STOPSIGNAL':
      config.stopSignal = instr.args.trim();
      meta(`STOPSIGNAL ${config.stopSignal}`);
      return;
    case 'VOLUME':
      meta(`VOLUME [${(instr.json ?? instr.args.split(/\s+/)).join(' ')}]`);
      return;
    case 'MAINTAINER':
      meta(`MAINTAINER ${instr.args}`);
      return;
  }
}

type CopyResult =
  | { ok: true; value: { hash: string; contents: string[]; from: string[] } }
  | { ok: false; vertexError: string; summary: string };

function copyStep(
  instr: Instruction,
  ctx: Record<string, string>,
  fs: DockerFs,
  workdir: string,
  env: Record<string, string>,
): CopyResult {
  const words = instr.json ?? instr.args.split(/\s+/).filter(Boolean);
  const args = words.filter((w) => !w.startsWith('--')).map((w) => expandTemplate(w, env));
  const sources = args.slice(0, -1);
  const destRaw = args[args.length - 1]!;
  const dest = resolvePath(workdir, destRaw);
  const destIsDir = destRaw.endsWith('/') || destRaw === '.' || destRaw.endsWith('/.') || isDir(fs, dest);
  if (sources.length > 1 && !destIsDir) {
    const msg = `When using ${instr.name} with more than one source file, the destination must be a directory and end with a /`;
    return { ok: false, vertexError: msg, summary: msg };
  }
  const ctxPaths = Object.keys(ctx).sort();
  const copies: [string, string][] = []; // [context path, image path]
  for (const srcRaw of sources) {
    const src = normPath(srcRaw.replace(/^\/+/, ''));
    let matched = false;
    if (src === '') {
      for (const p of ctxPaths) copies.push([p, `${dest}/${p}`]);
      matched = true;
    } else if (hasGlob(src)) {
      for (const p of ctxPaths) {
        if (matchPath(src, p)) {
          copies.push([p, destIsDir ? `${dest}/${basename(p)}` : dest]);
          matched = true;
        } else {
          // A glob can match a directory: copy its contents into dest/<dir>.
          const segs = p.split('/');
          for (let i = 1; i < segs.length; i++) {
            const d = segs.slice(0, i).join('/');
            if (matchPath(src, d)) {
              copies.push([p, `${dest}/${basename(d)}/${segs.slice(i).join('/')}`]);
              matched = true;
              break;
            }
          }
        }
      }
    } else if (ctx[src] !== undefined) {
      copies.push([src, destIsDir ? `${dest}/${basename(src)}` : dest]);
      matched = true;
    } else {
      const under = ctxPaths.filter((p) => p.startsWith(`${src}/`));
      for (const p of under) copies.push([p, `${dest}/${p.slice(src.length + 1)}`]);
      matched = under.length > 0;
    }
    if (!matched) {
      const refId = `${digestOf(`ref|${src}`).slice(0, 8)}-${digestOf(`ref2|${src}`).slice(0, 4)}::${digestOf(`ref3|${src}`).slice(0, 25)}`;
      const msg = `failed to calculate checksum of ref ${refId}: "/${src}": not found`;
      return { ok: false, vertexError: msg, summary: `failed to compute cache key: ${msg}` };
    }
  }
  const parts: string[] = [];
  const contents: string[] = [];
  for (const [from, to] of copies) {
    const target = normPath(to);
    mkdir(fs, dirname(target));
    fs[target] = { content: ctx[from]!, source: from };
    parts.push(`${from}>${target}:${hashString(ctx[from]!)}`);
    contents.push(ctx[from]!);
  }
  return { ok: true, value: { hash: digestOf(parts.join('\n')), contents, from: copies.map(([f]) => f) } };
}
