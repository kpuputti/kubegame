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
    // Node.js as PID 1 with no SIGTERM handler (lesson 3): it stops only at the end of the grace period.
    ignoresSigterm: true,
  });
}

export const SPROUT_WEB = `${REGISTRY}/sprout-web`;

/** The website (lesson 3's sprout-web), serving the plant list on port 3000. */
export function sproutWeb(version = '1.0'): ImageInfo {
  return makeImage(`${SPROUT_WEB}:${version}`, 52_428_800, {
    startupLogs: [`sprout-web ${version} starting`, 'listening on port 3000'],
    listensOn: [3000],
    response: '<h1>Your plants</h1>\n',
    // Node.js as PID 1 without a SIGTERM handler, like sprout-api.
    ignoresSigterm: true,
  });
}

/** Every Sproutwise image, for lessons that want the whole registry. */
export function sproutwiseImages(): ImageInfo[] {
  return [sproutApi('1.0'), sproutApi('1.1'), sproutApi('2.0'), sproutWeb('1.0')];
}
