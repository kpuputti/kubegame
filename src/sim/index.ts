// Public API of the simulator.

export * from './types';
export {
  createState,
  addNode,
  DEFAULT_NODES,
  KUBERNETES_VERSION,
  type CreateStateOptions,
  type NodeSpecInput,
} from './state';
export { tick, advance, advanceUntil, eventsOfTick, type TickResult } from './tick';
export { getObject, listObjects, objectKey, keyOf, DEFAULT_NAMESPACE } from './store';
export { killNode, restoreNode, crashContainer } from './faults';
export { routeRequest, serviceTargets, pickEndpoint, resolveServiceHost } from './routing';
export { makeImage } from './images';
export {
  applyObject,
  createObject,
  deleteObject,
  patchObject,
  updateObject,
  LAST_APPLIED,
} from './api/objects';
export { decodeManifest, objectFromManifest } from './api/manifest';
export { KINDS, kindInfo, resolveResource } from './kinds/registry';
