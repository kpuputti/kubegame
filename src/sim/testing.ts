// Helpers for tests and lesson definitions: build manifests and apply them
// to a state without going through the CLI.

import { applyObject, type ApplyOutcome } from './api/objects';
import { decodeManifest, objectFromManifest } from './api/manifest';
import { getObject, listObjects } from './store';
import type { Pod, SimState } from './types';

export function deploymentManifest(
  name: string,
  opts: {
    image?: string;
    replicas?: number;
    labels?: Record<string, string>;
    extra?: Record<string, unknown>;
  } = {},
) {
  const labels = opts.labels ?? { app: name };
  return {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: { name, labels },
    spec: {
      replicas: opts.replicas ?? 3,
      selector: { matchLabels: labels },
      template: {
        metadata: { labels },
        spec: {
          containers: [{ name: 'app', image: opts.image ?? 'nginx:1.27', ports: [{ containerPort: 80 }] }],
        },
      },
      ...opts.extra,
    },
  };
}

export function podManifest(
  name: string,
  container: Record<string, unknown> = {},
  spec: Record<string, unknown> = {},
  labels: Record<string, string> = { app: name },
) {
  return {
    apiVersion: 'v1',
    kind: 'Pod',
    metadata: { name, labels },
    spec: { containers: [{ name: 'app', image: 'nginx:1.27', ...container }], ...spec },
  };
}

export function serviceManifest(
  name: string,
  selector: Record<string, string> = { app: name },
  extra: Record<string, unknown> = {},
) {
  return {
    apiVersion: 'v1',
    kind: 'Service',
    metadata: { name },
    spec: { selector, ports: [{ port: 80, targetPort: 80 }], ...extra },
  };
}

/** Apply a manifest to a cloned state; throws on any error (for tests and puzzle setup). */
export function applyManifest(
  state: SimState,
  manifest: Record<string, unknown>,
): { state: SimState; outcome: ApplyOutcome } {
  const draft = structuredClone(state);
  const decoded = decodeManifest(manifest, 'manifest.yaml', (info, name, ns) =>
    Boolean(getObject(draft, info.kind, name, ns)),
  );
  if (!decoded.ok) throw new Error(decoded.error);
  const res = applyObject(draft, decoded.manifest, () =>
    objectFromManifest(decoded.info, decoded.manifest, decoded.namespace),
  );
  if (!res.ok) throw new Error(res.error.message);
  return { state: draft, outcome: res.value.outcome };
}

export function pods(state: SimState, prefix = ''): Pod[] {
  return listObjects(state, 'Pod').filter((p) => p.metadata.name.startsWith(prefix));
}

export function runningPods(state: SimState, prefix = ''): Pod[] {
  return pods(state, prefix).filter(
    (p) =>
      p.status.phase === 'Running' &&
      !p.metadata.deletionTimestamp &&
      p.status.containerStatuses?.every((c) => c.ready),
  );
}
