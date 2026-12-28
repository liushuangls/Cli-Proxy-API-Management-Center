import { isMap, parseDocument } from 'yaml';
import type { RequestConcurrency } from '@/types/visualConfig';
import { ConfigDraftConflictError } from '@/services/api/configPatch';
import { assertPortable, prepareParents } from './visualYamlStructure';

const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const readLimit = (value: unknown) => String(value ?? 0);
const fields = { global: 'global', perFile: 'per-file', perProvider: 'per-provider' } as const;
const defaults = Object.keys(fields) as (keyof typeof fields)[];
export function readConcurrency(root: Record<string, unknown>): RequestConcurrency {
  const data = record(record(root.requests).concurrency);
  const files = Object.entries(record(data.files)).map(([name, value]) => ({
    name,
    limit: readLimit(value),
  }));
  const providers = Object.entries(record(root['api-keys'])).flatMap(([family, list]) =>
    Array.isArray(list)
      ? list.map((item: unknown, index: number) => {
          const group = record(item);
          return {
            family,
            index,
            name: typeof group.name === 'string' ? group.name : '',
            limit: group.concurrency == null ? undefined : readLimit(group.concurrency),
          };
        })
      : []
  );
  return {
    global: readLimit(data.global),
    perFile: readLimit(data['per-file']),
    perProvider: readLimit(data['per-provider']),
    files,
    providers,
  };
}

export const validLimit = (value: string) => /^\d+$/.test(value) && Number(value) <= 1000000;
export function validConcurrency(v: RequestConcurrency) {
  return [
    ...defaults.map((k) => v[k]),
    ...v.files.map((row) => row.limit),
    ...v.providers.map((row) => row.limit),
  ].every((r) => r === undefined || validLimit(r));
}

type Doc = ReturnType<typeof parseDocument>;
function putRule(doc: Doc, path: string[], before?: string, after?: string) {
  if (before === after) return;
  prepareParents(doc, path.slice(0, -1), !!after);
  assertPortable(doc.getIn(path, true), path);
  if (!after) {
    doc.deleteIn(path);
    for (let i = path.length - 1; i > 0; i--) {
      const parent = path.slice(0, i);
      const node = doc.getIn(parent, true);
      if (!isMap(node) || node.items.length) break;
      doc.deleteIn(parent);
    }
    return;
  }
  doc.setIn(path, Number(after));
}

export function writeConcurrency(doc: Doc, base: RequestConcurrency, next: RequestConcurrency) {
  if (!validConcurrency(next)) throw new ConfigDraftConflictError(['requests', 'concurrency']);
  const root = ['requests', 'concurrency'];
  for (const key of defaults) putRule(doc, [...root, fields[key]], base[key], next[key]);
  const oldFiles = new Map(base.files.map((row) => [row.name, row.limit]));
  const newFiles = new Map(next.files.map((row) => [row.name, row.limit]));
  for (const file of new Set([...oldFiles.keys(), ...newFiles.keys()])) {
    putRule(doc, [...root, 'files', file], oldFiles.get(file), newFiles.get(file));
  }
  // Never send a stale array index to a different provider. Only touch the
  // concurrency child, preserving credentials and opaque provider fields.
  for (const [i, row] of next.providers.entries()) {
    const old = base.providers[i];
    if (!old || old.family !== row.family || old.index !== row.index || old.name !== row.name)
      throw new ConfigDraftConflictError(['api-keys', row.family]);
    if (old.limit === row.limit) continue;
    const group = ['api-keys', row.family, row.index];
    const path = ['api-keys', row.family, String(row.index), 'concurrency'];
    if (!isMap(doc.getIn(group, true)) || (doc.getIn([...group, 'name']) ?? '') !== row.name)
      throw new ConfigDraftConflictError(path);
    const rule = [...group, 'concurrency'];
    assertPortable(doc.getIn(rule, true), path);
    if (row.limit === undefined) doc.deleteIn(rule);
    else doc.setIn(rule, Number(row.limit));
  }
}
