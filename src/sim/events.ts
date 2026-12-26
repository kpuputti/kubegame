// Recording what happened: SimEvents for the reasoning log / control plane
// animation, and Kubernetes Event objects for `describe` and `get events`.

import { putObject } from './store';
import type {
  Component,
  EventAggregate,
  KubeEvent,
  KubeObject,
  ObjectRef,
  SimEvent,
  SimState,
} from './types';

const LOG_CAP = 2000;

/** Map sim components to the `source.component` / describe "From" column. */
const SOURCE_NAME: Partial<Record<Component, string>> = {
  scheduler: 'default-scheduler',
  'deployment-controller': 'deployment-controller',
  'replicaset-controller': 'replicaset-controller',
  'endpoint-controller': 'endpoint-controller',
  'node-lifecycle-controller': 'node-controller',
  kubelet: 'kubelet',
  'kube-proxy': 'kube-proxy',
};

export function refOf(obj: KubeObject, fieldPath?: string): ObjectRef {
  const ref: ObjectRef = { kind: obj.kind, name: obj.metadata.name, uid: obj.metadata.uid };
  if (obj.metadata.namespace) ref.namespace = obj.metadata.namespace;
  if (fieldPath) ref.fieldPath = fieldPath;
  return ref;
}

export interface LogInput {
  component: Component;
  reason: string;
  message: string;
  type?: 'Normal' | 'Warning';
  object?: ObjectRef;
  node?: string;
}

/** Append to the reasoning log only (no Kubernetes Event). */
export function logSim(state: SimState, input: LogInput): SimEvent {
  const ev: SimEvent = {
    time: state.time,
    tick: state.tick,
    component: input.component,
    reason: input.reason,
    message: input.message,
    type: input.type ?? 'Normal',
  };
  if (input.object) ev.object = input.object;
  if (input.node) ev.node = input.node;
  state.log.push(ev);
  if (state.log.length > LOG_CAP) state.log.splice(0, state.log.length - LOG_CAP);
  return ev;
}

export interface EventInput {
  component: Component;
  object: ObjectRef;
  reason: string;
  /** Message stored on the Kubernetes Event (real wording). */
  message: string;
  type?: 'Normal' | 'Warning';
  host?: string;
  /** Optional friendlier line for the reasoning log; defaults to `message`. */
  explain?: string;
  /** Event source component when it differs from the sim component's usual name. */
  sourceComponent?: string;
  /** The source just restarted: its event correlator is empty, so this never adds to an earlier Event. */
  fresh?: boolean;
}

/** client-go's EventAggregator: 10 distinct messages within 10 minutes get combined. */
const AGGREGATE_MAX_MESSAGES = 10;
const AGGREGATE_INTERVAL_SECONDS = 600;
const COMBINED_PREFIX = '(combined from similar events): ';

/**
 * Record a Kubernetes Event plus a reasoning log entry. Like the real event
 * correlator, an identical event (same object, reason, message, source)
 * bumps `count`, and once one source has sent 10 different messages with the
 * same reason about one object, further ones go into a single
 * "(combined from similar events)" Event.
 */
export function recordEvent(state: SimState, input: EventInput): void {
  const source = {
    component: input.sourceComponent ?? SOURCE_NAME[input.component] ?? input.component,
    ...(input.host ? { host: input.host } : {}),
  };
  const type = input.type ?? 'Normal';
  const obj = input.object;
  const aggKey = [
    source.component,
    source.host ?? '',
    obj.kind,
    obj.namespace ?? '',
    obj.name,
    obj.uid ?? '',
    type,
    input.reason,
  ].join('|');
  const correlator = (state.eventCorrelator ??= {});
  const prev = input.fresh ? undefined : correlator[aggKey];
  const agg: EventAggregate =
    prev && state.time - prev.last <= AGGREGATE_INTERVAL_SECONDS ? prev : { messages: [], last: state.time };
  agg.last = state.time;
  if (!agg.messages.includes(input.message)) agg.messages.push(input.message);
  let combined = false;
  if (agg.messages.length >= AGGREGATE_MAX_MESSAGES) {
    agg.messages.shift();
    combined = true;
  }
  correlator[aggKey] = agg;
  const message = combined ? COMBINED_PREFIX + input.message : input.message;

  const existing = input.fresh
    ? undefined
    : combined
      ? Object.values(state.objects).find(
          (o): o is KubeEvent => o.kind === 'Event' && o.metadata.name === agg.combined,
        )
      : Object.values(state.objects).find(
          (o): o is KubeEvent =>
            o.kind === 'Event' &&
            o.involvedObject.uid === obj.uid &&
            o.involvedObject.name === obj.name &&
            o.involvedObject.kind === obj.kind &&
            o.reason === input.reason &&
            o.message === input.message &&
            o.source.component === source.component,
        );
  if (existing) {
    existing.count += 1;
    existing.lastTimestamp = state.time;
    existing.message = message;
    putObject(state, existing);
  } else {
    state.counters.eventSeq += 1;
    const name = `${obj.name}.${(0x1880000000000000n + BigInt(state.time) * 1000000000n + BigInt(state.counters.eventSeq)).toString(16)}`;
    if (combined) agg.combined = name;
    const ev: KubeEvent = {
      apiVersion: 'v1',
      kind: 'Event',
      metadata: {
        name,
        namespace: obj.namespace ?? 'default',
        uid: `event-${state.counters.eventSeq}`,
        resourceVersion: '0',
        creationTimestamp: state.time,
      },
      involvedObject: obj,
      reason: input.reason,
      message,
      type,
      source,
      count: 1,
      firstTimestamp: state.time,
      lastTimestamp: state.time,
    };
    putObject(state, ev);
  }
  logSim(state, {
    component: input.component,
    reason: input.reason,
    message: input.explain ?? input.message,
    type,
    object: obj,
    ...(input.host ? { node: input.host } : {}),
  });
}

/** Events about one object, oldest first (what `kubectl describe` shows). */
export function eventsFor(state: SimState, ref: { kind: string; name: string; uid?: string }): KubeEvent[] {
  return Object.values(state.objects)
    .filter(
      (o): o is KubeEvent =>
        o.kind === 'Event' &&
        o.involvedObject.kind === ref.kind &&
        o.involvedObject.name === ref.name &&
        (!ref.uid || !o.involvedObject.uid || o.involvedObject.uid === ref.uid),
    )
    .sort((a, b) => a.firstTimestamp - b.firstTimestamp || a.metadata.name.localeCompare(b.metadata.name));
}
