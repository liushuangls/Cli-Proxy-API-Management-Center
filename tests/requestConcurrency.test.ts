import { describe, expect, test } from 'bun:test';
import { parseDocument } from 'yaml';
import {
  readConcurrency,
  validConcurrency,
  writeConcurrency,
} from '../src/features/config/requestConcurrency';

const yaml = `requests:
  proxy-url: direct
api-keys:
  claude:
    - name: first
      keys: [{api-key: one}, {api-key: two}]
      auth-field: ANTHROPIC_API_KEY
    - name: second
      keys: []
  openai-compatibility:
    - name: custom
      keys: []
      concurrency: 3
`;
describe('request concurrency editor', () => {
  test('round trips file names, group limits and explicit unlimited overrides', () => {
    const doc = parseDocument(yaml);
    const before = readConcurrency(doc.toJS());
    const next = structuredClone(before);
    expect(before.global).toBe('0');
    next.global = '5';
    next.perFile = '2';
    next.perProvider = '4';
    next.files.push({ name: 'a.b@example.invalid.json', limit: '0' });
    next.providers[0].limit = '1';
    delete next.providers[2].limit;
    writeConcurrency(doc, before, next);
    const root = parseDocument(doc.toString()).toJS();
    expect(root.requests['proxy-url']).toBe('direct');
    expect(root.requests.concurrency.files['a.b@example.invalid.json']).toBe(0);
    expect(root['api-keys'].claude[0].keys).toHaveLength(2);
    expect(root['api-keys'].claude[0]['auth-field']).toBe('ANTHROPIC_API_KEY');
    expect(root['api-keys'].claude[0].concurrency).toEqual(1);
    expect(root['api-keys']['openai-compatibility'][0].concurrency).toBeUndefined();
    expect(readConcurrency(root)).toEqual(next);
  });
  test('restoring defaults removes only the targeted override', () => {
    const doc = parseDocument(`requests: {concurrency: {files: {a.json: 0}, per-file: 2}}`);
    const before = readConcurrency(doc.toJS());
    writeConcurrency(doc, before, { ...before, files: [] });
    expect(doc.toJS().requests.concurrency).toEqual({ 'per-file': 2 });
  });
  test('rejects invalid limits and a renamed target', () => {
    for (const bad of ['-1', '1.2', '', '1000001', '1e2']) {
      const draft = readConcurrency({});
      draft.perProvider = bad;
      expect(validConcurrency(draft)).toBe(false);
    }
    const doc = parseDocument(yaml);
    const base = readConcurrency(doc.toJS());
    const draft = structuredClone(base);
    draft.providers[0].limit = '2';
    doc.setIn(['api-keys', 'claude', 0, 'name'], 'other');
    expect(() => writeConcurrency(doc, base, draft)).toThrow();
  });
});
