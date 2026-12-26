// Every real pod gets a projected service-account token volume named
// kube-api-access-<5 chars>, mounted read-only in each container. The sim
// doesn't model volumes, but shows this one so `describe` and `-o yaml` look
// like the real thing. The suffix is derived from the pod's uid.

import { hashString } from '../../sim/rng';
import { SAFE_ALPHABET } from '../../sim/names';
import type { Pod } from '../../sim/types';

export const SA_MOUNT_PATH = '/var/run/secrets/kubernetes.io/serviceaccount';

export function saVolumeName(pod: Pod): string {
  const seed = pod.metadata.uid || pod.metadata.name;
  let s = '';
  for (let i = 0; i < 5; i++) s += SAFE_ALPHABET[hashString(`${seed}/${i}`) % SAFE_ALPHABET.length];
  return `kube-api-access-${s}`;
}

export function saVolumeJson(name: string): Record<string, unknown> {
  return {
    name,
    projected: {
      defaultMode: 420,
      sources: [
        { serviceAccountToken: { expirationSeconds: 3607, path: 'token' } },
        { configMap: { items: [{ key: 'ca.crt', path: 'ca.crt' }], name: 'kube-root-ca.crt' } },
        {
          downwardAPI: {
            items: [{ fieldRef: { apiVersion: 'v1', fieldPath: 'metadata.namespace' }, path: 'namespace' }],
          },
        },
      ],
    },
  };
}
