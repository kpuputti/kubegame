// Table printers by kind. Adding a kind: write its printer and register it here.

import type { Kind, KubeObject } from '../../../sim/types';
import { eventPrinter, nodePrinter } from './cluster';
import { endpointSlicePrinter, endpointsPrinter, servicePrinter } from './network';
import type { TablePrinter } from './types';
import { deploymentPrinter, podPrinter, replicaSetPrinter } from './workloads';

export const PRINTERS: Record<Kind, TablePrinter> = {
  Pod: podPrinter as TablePrinter,
  Deployment: deploymentPrinter as TablePrinter,
  ReplicaSet: replicaSetPrinter as TablePrinter,
  Service: servicePrinter as TablePrinter,
  Endpoints: endpointsPrinter as TablePrinter,
  EndpointSlice: endpointSlicePrinter as TablePrinter,
  Node: nodePrinter as TablePrinter,
  Event: eventPrinter as TablePrinter,
};

export function printerFor(obj: KubeObject): TablePrinter {
  return PRINTERS[obj.kind];
}

export type { TablePrinter } from './types';
