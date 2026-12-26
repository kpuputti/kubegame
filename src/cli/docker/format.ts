// Cell formatting shared by docker's table printers.

import type { DockerContainer, DockerPortBinding } from '../../sim/docker/types';
import { dockerHumanDuration } from '../../sim/time';
import { tabwrite } from '../tabwriter';

/** docker/cli's tables: tabwriter.NewWriter(out, 10, 1, 3, ' ', 0). */
export function dockerTable(rows: string[][]): string {
  return tabwrite(rows.map((r) => r.join('\t')).join('\n'), { minWidth: 10, padding: 3 });
}

/** formatter.Ellipsis: cut to `max` display characters, the last one being "…". */
export function ellipsis(s: string, max: number): string {
  const chars = [...s];
  if (chars.length <= max) return s;
  return `${chars.slice(0, max - 1).join('')}…`;
}

/** The COMMAND column: args with spaces in single quotes, truncated to 20, Go-quoted. */
export function commandCell(argv: string[], trunc: boolean): string {
  const command = argv.map((a) => (a.includes(' ') ? `'${a}'` : a)).join(' ');
  return JSON.stringify(trunc ? ellipsis(command, 20) : command);
}

function bindingText(p: DockerPortBinding): string[] {
  const target = `${p.hostPort}->${p.containerPort}/${p.protocol}`;
  if (p.hostIp === '0.0.0.0') return [`0.0.0.0:${target}`, `[::]:${target}`];
  return [`${p.hostIp}:${target}`];
}

/** The PORTS column (only running containers show ports). */
export function portsCell(c: DockerContainer): string {
  if (c.state !== 'running') return '';
  const parts: string[] = [];
  const sorted = [...c.ports].sort((a, b) => a.containerPort - b.containerPort || a.hostPort - b.hostPort);
  for (const p of sorted) parts.push(...bindingText(p));
  for (const e of c.exposedPorts) {
    const [port, proto] = e.split('/');
    if (!c.ports.some((p) => String(p.containerPort) === port && p.protocol === proto)) parts.push(e);
  }
  return parts.join(', ');
}

export function ago(now: number, then: number): string {
  return `${dockerHumanDuration(now - then)} ago`;
}

export function statusCell(c: DockerContainer, now: number): string {
  switch (c.state) {
    case 'created':
      return 'Created';
    case 'running':
      return `Up ${dockerHumanDuration(now - (c.startedAt ?? now))}`;
    case 'exited':
      return `Exited (${c.exitCode ?? 0}) ${ago(now, c.finishedAt ?? now)}`;
  }
}
