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

/**
 * The website (lesson 3's sprout-web), serving the plant list on port 3000.
 * From 1.1 its server fetches the plants from sprout-api at API_URL itself
 * (lesson 10), so it needs API_URL and shows an error page when the API
 * can't be reached.
 */
export function sproutWeb(version = '1.0'): ImageInfo {
  if (version !== '1.0') {
    return makeImage(`${SPROUT_WEB}:${version}`, 52_431_872, {
      startupLogs: [`sprout-web ${version} starting`, 'using API at ${API_URL}', 'listening on port 3000'],
      listensOn: [3000],
      response:
        '<h1>Your plants</h1>\n<ul><li>Fern: water today</li><li>Cactus: fine for two weeks</li><li>Basil: water tomorrow</li></ul>\n',
      requiresEnv: [
        { name: 'API_URL', logs: ['error: API_URL is not set. Set it to the address of sprout-api.'] },
      ],
      upstream: {
        env: 'API_URL',
        failure: "<h1>Your plants</h1>\n<p>Can't reach the plant service at ${URL}</p>\n",
        // It reads the plant list from the API's JSON; any other answer (another web page) fails.
        expects: '"plants"',
      },
      ignoresSigterm: true,
    });
  }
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
  return [sproutApi('1.0'), sproutApi('1.1'), sproutApi('2.0'), sproutWeb('1.0'), sproutWeb('1.1')];
}
