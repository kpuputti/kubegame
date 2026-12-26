// Sproutwise's own container images, shared by the lessons. They live on the
// team registry, a made-up host under the reserved `.example` domain.

import { makeImage } from '../sim/images';
import type { ImageInfo } from '../sim/types';

export const REGISTRY = 'registry.sproutwise.example';

export const SPROUT_API = `${REGISTRY}/sprout-api`;

export function sproutApi(version = '1.0'): ImageInfo {
  return makeImage(`${SPROUT_API}:${version}`, 48_213_504, {
    startupLogs: [`sprout-api ${version} starting`, 'loaded 3 watering schedules', 'listening on port 8080'],
    listensOn: [8080],
    response: '{"status":"ok","plants":3}\n',
  });
}

/** Every Sproutwise image, for lessons that want the whole registry. */
export function sproutwiseImages(): ImageInfo[] {
  return [sproutApi('1.0')];
}
