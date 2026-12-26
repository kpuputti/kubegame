// What `curl http://localhost:<port>/<path>` prints for a request to a
// published Docker port (for the shell's curl builtin).

import { requestHostPort } from '../../sim/docker/network';
import type { SimState } from '../../sim/types';
import { result, type CommandResult } from '../types';

/** Parse "localhost:8080/path", "http://127.0.0.1:8080" etc. Undefined for other hosts. */
export function parseLocalUrl(url: string): { port: number; path: string } | undefined {
  const m = /^(?:https?:\/\/)?(localhost|127\.0\.0\.1|0\.0\.0\.0)(?::(\d+))?(\/.*)?$/.exec(url.trim());
  if (!m) return undefined;
  return { port: m[2] ? Number(m[2]) : 80, path: m[3] ?? '/' };
}

/** Run curl against the simulated Docker host. Exit codes and messages are curl 8's. */
export function curlDocker(state: SimState, url: string): CommandResult {
  const target = parseLocalUrl(url);
  if (!target) {
    return result(
      state,
      [
        {
          stream: 'err',
          text: `curl: (6) Could not resolve host: ${url.replace(/^https?:\/\//, '').split(/[/:]/)[0]}`,
        },
      ],
      6,
    );
  }
  const { state: next, result: r } = requestHostPort(state, target.port, target.path);
  if (r.ok) {
    const body = r.body.endsWith('\n') ? r.body.slice(0, -1) : r.body;
    return result(next, body === '' ? [] : [{ stream: 'out', text: body }], 0);
  }
  if (r.error === 'refused') {
    return result(
      next,
      [
        {
          stream: 'err',
          text: `curl: (7) Failed to connect to localhost port ${target.port} after 0 ms: Couldn't connect to server`,
        },
      ],
      7,
    );
  }
  return result(next, [{ stream: 'err', text: 'curl: (56) Recv failure: Connection reset by peer' }], 56);
}
