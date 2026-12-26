// HTTP requests to published ports (what `curl localhost:8080` reaches).

import { SIM_EPOCH_MS } from '../time';
import type { SimState } from '../types';
import { appendContainerLog } from './containers';
import { isDir, isFile, normPath } from './fs';
import { registryCatalog } from './registry';
import { envToVars, expandTemplate } from './template';
import type { DockerContainer } from './types';

export type HttpOutcome =
  | { ok: true; status: number; body: string; container: string }
  /** refused: nothing listens on the host port. reset: Docker accepted it but nothing listens in the container. */
  | { ok: false; error: 'refused' | 'reset' };

export interface HttpResult {
  /** New state (request logs appended). The input state is not modified. */
  state: SimState;
  result: HttpOutcome;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function clfTime(time: number): string {
  const d = new Date(SIM_EPOCH_MS + time * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())}/${MONTHS[d.getUTCMonth()]}/${d.getUTCFullYear()}:${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} +0000`;
}

function pyTime(time: number): string {
  const d = new Date(SIM_EPOCH_MS + time * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())}/${MONTHS[d.getUTCMonth()]}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

/** The running container publishing `hostPort` (TCP), if any. */
export function containerOnHostPort(state: SimState, hostPort: number): DockerContainer | undefined {
  return state.docker?.containers.find(
    (c) => c.state === 'running' && c.ports.some((p) => p.hostPort === hostPort && p.protocol === 'tcp'),
  );
}

export function requestHostPort(prev: SimState, hostPort: number, path = '/', method = 'GET'): HttpResult {
  const found = containerOnHostPort(prev, hostPort);
  if (!found) return { state: prev, result: { ok: false, error: 'refused' } };
  const binding = found.ports.find((p) => p.hostPort === hostPort && p.protocol === 'tcp')!;
  const b = found.behaviour;
  const ready = (b.readyAfterSeconds ?? 0) <= prev.time - (found.startedAt ?? prev.time);
  if (!(b.listensOn ?? []).includes(binding.containerPort) || !ready) {
    return { state: prev, result: { ok: false, error: 'reset' } };
  }
  const state = structuredClone(prev);
  const c = state.docker!.containers.find((x) => x.id === found.id)!;
  const { status, body, wireBytes } = respond(state, c, path, hostPort);
  if (b.requestLog) {
    const vars = {
      ...b.vars,
      ...envToVars(c.env),
      method,
      path,
      status: String(status),
      bytes: String(wireBytes ?? new TextEncoder().encode(body).length),
      clfTime: clfTime(state.time),
      pyTime: pyTime(state.time),
    };
    appendContainerLog(c, expandTemplate(b.requestLog, vars), state.time, b.logStream ?? 'out');
  }
  return { state, result: { ok: true, status, body, container: c.name } };
}

function respond(
  state: SimState,
  c: DockerContainer,
  path: string,
  hostPort: number,
): { status: number; body: string; wireBytes?: number } {
  const b = c.behaviour;
  const cleanPath = path.split('?')[0] || '/';
  if (b.registryApi) {
    if (cleanPath === '/v2/' || cleanPath === '/v2') return { status: 200, body: '{}' };
    const catalog = registryCatalog(state.docker!, hostPort);
    if (cleanPath === '/v2/_catalog') {
      return { status: 200, body: `${JSON.stringify({ repositories: Object.keys(catalog).sort() })}\n` };
    }
    const tags = /^\/v2\/(.+)\/tags\/list$/.exec(cleanPath);
    if (tags && catalog[tags[1]!]) {
      return { status: 200, body: `${JSON.stringify({ name: tags[1], tags: catalog[tags[1]!]!.sort() })}\n` };
    }
    if (cleanPath === '/') return { status: 200, body: '' };
    return { status: 404, body: '404 page not found\n' };
  }
  if (b.staticRoot) {
    const image = state.docker!.images.find((i) => i.id === c.imageId);
    const fs = image?.fs ?? {};
    let file = normPath(`${b.staticRoot}/${cleanPath}`);
    if (isDir(fs, file)) file = `${file === '/' ? '' : file}/index.html`;
    if (isFile(fs, file)) return { status: 200, body: fs[file]!.content };
    const server = b.serverName ?? 'nginx';
    const body = `<html>\n<head><title>404 Not Found</title></head>\n<body>\n<center><h1>404 Not Found</h1></center>\n<hr><center>${server}</center>\n</body>\n</html>\n`;
    // nginx sends this page with CRLF line endings; the body keeps LF for the
    // terminal, but the access log counts the bytes actually sent.
    return {
      status: 404,
      body,
      wireBytes: new TextEncoder().encode(body).length + body.split('\n').length - 1,
    };
  }
  return { status: 200, body: b.response ?? '' };
}
