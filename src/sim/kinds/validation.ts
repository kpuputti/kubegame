// Field errors in the API server's wording (k8s.io/apimachinery field.Error).

import { validateDns1123Label, validateDns1123Subdomain } from '../names';
import type { Labels, ObjectMeta } from '../types';

export type FieldError =
  | { type: 'Required'; field: string; detail?: string }
  | { type: 'Invalid'; field: string; value: unknown; detail: string }
  | { type: 'Unsupported'; field: string; value: string; supported: string[] }
  | { type: 'Duplicate'; field: string; value: unknown }
  | { type: 'NotFound'; field: string; value: unknown }
  | { type: 'Forbidden'; field: string; detail: string };

/** Go-ish rendering of a value in an error message. */
export function renderValue(v: unknown): string {
  if (typeof v === 'string') return JSON.stringify(v);
  if (v === null || v === undefined) return 'null';
  // Pre-rendered Go struct syntax (e.g. for immutable selector errors).
  if (typeof v === 'object' && '__go' in v && typeof v.__go === 'string') return v.__go;
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

export function formatFieldError(e: FieldError): string {
  switch (e.type) {
    case 'Required':
      return `${e.field}: Required value${e.detail ? `: ${e.detail}` : ''}`;
    case 'Invalid':
      return `${e.field}: Invalid value: ${renderValue(e.value)}: ${e.detail}`;
    case 'Unsupported':
      return `${e.field}: Unsupported value: ${JSON.stringify(e.value)}: supported values: ${e.supported.map((s) => JSON.stringify(s)).join(', ')}`;
    case 'Duplicate':
      return `${e.field}: Duplicate value: ${renderValue(e.value)}`;
    case 'NotFound':
      return `${e.field}: Not found: ${renderValue(e.value)}`;
    case 'Forbidden':
      return `${e.field}: Forbidden: ${e.detail}`;
  }
}

/** `The Pod "x" is invalid: ...` with the real single/multi-error layout. */
export function formatInvalid(kind: string, name: string, errors: FieldError[]): string {
  if (errors.length === 1) return `The ${kind} "${name}" is invalid: ${formatFieldError(errors[0]!)}`;
  return `The ${kind} "${name}" is invalid: \n${errors.map((e) => `* ${formatFieldError(e)}`).join('\n')}`;
}

const LABEL_VALUE = /^(([A-Za-z0-9][-A-Za-z0-9_.]*)?[A-Za-z0-9])?$/;
const LABEL_NAME = /^([A-Za-z0-9][-A-Za-z0-9_.]*)?[A-Za-z0-9]$/;

export function validateLabels(labels: Labels | undefined, field: string): FieldError[] {
  const errs: FieldError[] = [];
  for (const [k, v] of Object.entries(labels ?? {})) {
    const name = k.includes('/') ? k.split('/').pop()! : k;
    if (!LABEL_NAME.test(name) || name.length > 63) {
      errs.push({
        type: 'Invalid',
        field,
        value: k,
        detail:
          "name part must consist of alphanumeric characters, '-', '_' or '.', and must start and end with an alphanumeric character (e.g. 'MyName',  or 'my.name',  or '123-abc', regex used for validation is '([A-Za-z0-9][-A-Za-z0-9_.]*)?[A-Za-z0-9]')",
      });
    }
    if (typeof v !== 'string' || !LABEL_VALUE.test(v) || v.length > 63) {
      errs.push({
        type: 'Invalid',
        field,
        value: v,
        detail:
          "a valid label must be an empty string or consist of alphanumeric characters, '-', '_' or '.', and must start and end with an alphanumeric character (e.g. 'MyValue',  or 'my_value',  or '12345', regex used for validation is '(([A-Za-z0-9][-A-Za-z0-9_.]*)?[A-Za-z0-9])?')",
      });
    }
  }
  return errs;
}

export function validateMeta(meta: ObjectMeta, opts: { dns1035?: boolean } = {}): FieldError[] {
  const errs: FieldError[] = [];
  if (!meta.name) {
    errs.push({ type: 'Required', field: 'metadata.name', detail: 'name or generateName is required' });
  } else if (opts.dns1035) {
    if (!/^[a-z]([-a-z0-9]*[a-z0-9])?$/.test(meta.name) || meta.name.length > 63) {
      errs.push({
        type: 'Invalid',
        field: 'metadata.name',
        value: meta.name,
        detail:
          "a DNS-1035 label must consist of lower case alphanumeric characters or '-', start with an alphabetic character, and end with an alphanumeric character (e.g. 'my-name',  or 'abc-123', regex used for validation is '[a-z]([-a-z0-9]*[a-z0-9])?')",
      });
    }
  } else {
    const msg = validateDns1123Subdomain(meta.name);
    if (msg) errs.push({ type: 'Invalid', field: 'metadata.name', value: meta.name, detail: msg });
  }
  errs.push(...validateLabels(meta.labels, 'metadata.labels'));
  return errs;
}

export function validateDnsLabelField(value: string, field: string): FieldError[] {
  const msg = validateDns1123Label(value);
  return msg ? [{ type: 'Invalid', field, value, detail: msg }] : [];
}
