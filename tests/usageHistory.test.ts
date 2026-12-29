import { afterEach, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '@/i18n/locales/en.json';
import { formatCost } from '@/features/authFiles/usageCostFormat';
import { UsageCostSummary, UsageCostCell } from '@/features/authFiles/components/UsageCost';
import { CacheNote } from '@/features/authFiles/components/AuthFileUsageSheet';
import { readFileSync } from 'node:fs';
import { apiClient } from '../src/services/api/client';
import { getCredentialUsage, normalizeCredentialUsage } from '../src/services/api/usageHistory';

function fixture() {
  const tokens = {
    input: 100,
    output: 50,
    cache_read: 40,
    cache_write: 10,
    reasoning: 20,
    total: 150,
    unclassified: 0,
  };
  const totals = {
    requests: 2,
    success: 1,
    failed: 1,
    success_rate: 50,
    cache_hit_rate: 40,
    additional_events: 0,
    uncertain_events: 0,
    tokens,
  };
  return {
    auth_index: 'auth-a',
    from: '2026-11-12T00:00:00Z',
    to: '2026-11-13T00:00:00Z',
    available_since: '2026-11-01T00:00:00Z',
    retention_days: 30,
    totals,
    models: [{ model: 'model-a', ...totals }],
    events: [
      {
        execution_id: 'one',
        trace_id: 'trace',
        timestamp: '2026-11-12T12:00:00Z',
        model: 'model-a',
        alias: 'alias-a',
        response_model: '',
        additional_usage: false,
        failed: true,
        status_code: 502,
        error_code: 'stream_truncated',
        latency_ms: 500,
        quality: 'complete',
        tokens,
      },
    ],
    page: 1,
    page_size: 25,
    total_events: 2,
  };
}

describe('credential usage response', () => {
  test('cache rate uses input rather than total tokens, and remains unknown without input', () => {
    const raw = fixture();
    raw.totals.cache_hit_rate = 90;
    expect(() => normalizeCredentialUsage(raw)).toThrow();
    const zero = fixture();
    const emptyTokens = {
      input: 0,
      output: 50,
      cache_read: 0,
      cache_write: 0,
      reasoning: 0,
      total: 50,
      unclassified: 0,
    };
    expect(
      normalizeCredentialUsage({
        ...zero,
        models: [],
        totals: { ...zero.totals, tokens: emptyTokens, cache_hit_rate: null },
      }).totals.cacheHitRate
    ).toBeNull();
  });
  test('normalizes fields without adding token subsets twice', () => {
    const data = normalizeCredentialUsage(fixture());
    expect(data.totals.tokens).toEqual({
      input: 100,
      output: 50,
      cacheRead: 40,
      cacheWrite: 10,
      reasoning: 20,
      total: 150,
      unclassified: 0,
    });
    expect(data.events[0]).toMatchObject({
      executionId: 'one',
      errorCode: 'stream_truncated',
      failed: true,
    });
    expect(data.models[0].successRate).toBe(50);
    expect(data.totals.cacheHitRate).toBe(40);
  });

  test('preserves null success rate when there are no attempts', () => {
    const data = fixture();
    const empty = {
      ...data,
      totals: { ...data.totals, requests: 0, success: 0, failed: 0, success_rate: null },
      models: [],
      events: [],
      total_events: 0,
    };
    expect(normalizeCredentialUsage(empty).totals.successRate).toBeNull();
    expect(() =>
      normalizeCredentialUsage({ ...empty, totals: { ...empty.totals, success_rate: 100 } })
    ).toThrow();
  });

  test('rejects partial or inconsistent responses rather than showing zeros', () => {
    expect(() => normalizeCredentialUsage({})).toThrow();
    const data = fixture();
    data.totals.tokens.total += data.totals.tokens.cache_read;
    expect(() => normalizeCredentialUsage(data)).toThrow();
    const invalid = fixture();
    invalid.totals.success_rate = 100;
    expect(() => normalizeCredentialUsage(invalid)).toThrow();
  });

  test('all supported locales supply the complete usage vocabulary', () => {
    const locales = ['en', 'zh-CN', 'zh-TW', 'ru', 'vi', 'ko', 'tr'];
    const sections = locales.map(
      (locale) =>
        JSON.parse(
          readFileSync(new URL(`../src/i18n/locales/${locale}.json`, import.meta.url), 'utf8')
        ).auth_usage
    );
    for (const section of sections)
      expect(Object.keys(section).sort()).toEqual(Object.keys(sections[0]).sort());
  });
});

const originalCapture = apiClient.captureConnection;
afterEach(() => {
  apiClient.captureConnection = originalCapture;
  apiClient.setConfig({ apiBase: '', managementKey: '' });
});

test('pagination pins the server time window and retains credential scope', async () => {
  const captured = originalCapture.call(apiClient);
  let params: unknown;
  captured.get = (async (url, config) => {
    expect(url).toBe('/observability/usage/credentials');
    params = config?.params;
    return fixture();
  }) as typeof captured.get;
  apiClient.captureConnection = () => captured;
  await getCredentialUsage(
    'auth-a',
    { range: '24h', page: 2, from: fixture().from, to: fixture().to },
    new AbortController().signal
  );
  expect(Object.fromEntries(params as URLSearchParams)).toEqual({
    auth_index: 'auth-a',
    page: '2',
    page_size: '25',
    from: fixture().from,
    to: fixture().to,
  });
});

test('late responses cannot cross a connection change, including ABA switches', async () => {
  apiClient.setConfig({ apiBase: 'https://server-a.invalid', managementKey: 'fixture-a' });
  const captured = originalCapture.call(apiClient);
  let resolve!: (value: ReturnType<typeof fixture>) => void;
  captured.get = (() =>
    new Promise((done) => {
      resolve = done;
    })) as typeof captured.get;
  apiClient.captureConnection = () => captured;
  const pending = getCredentialUsage(
    'auth-a',
    { range: '24h', page: 1 },
    new AbortController().signal
  );
  apiClient.setConfig({ apiBase: 'https://server-b.invalid', managementKey: 'fixture-b' });
  apiClient.setConfig({ apiBase: 'https://server-a.invalid', managementKey: 'fixture-a' });
  resolve(fixture());
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
});

test('provider history requests and verifies the complete credential group', async () => {
  const captured = originalCapture.call(apiClient);
  let reported = ['a', 'b'];
  captured.get = (async (_url, config) => {
    expect((config?.params as URLSearchParams).getAll('auth_id')).toEqual(['a', 'b']);
    return { ...fixture(), auth_index: undefined, auth_ids: reported };
  }) as typeof captured.get;
  apiClient.captureConnection = () => captured;
  const read = () =>
    getCredentialUsage(['a', 'b'], { range: '7d', page: 1 }, new AbortController().signal);
  expect((await read()).totals.requests).toBe(2);
  reported = ['a'];
  await expect(read()).rejects.toThrow();
});

test('cache diagnostics distinguish prefix differences, drops, possible expiry and missing evidence', async () => {
  const i18n = createInstance();
  await i18n.init({ lng: 'en', resources: { en: { translation: en } } });
  const base = fixture();
  const event = {
    ...base.events[0],
    failed: false,
    status_code: 200,
    error_code: '',
    tokens: { ...base.events[0].tokens, cache_read: 0 },
  };
  const compare = {
    previous_at: '2026-11-12T11:54:00Z',
    previous_read: 80,
    reason: 'message',
    message: 2,
  };
  const render = (patch: Record<string, unknown>) => {
    const data = normalizeCredentialUsage({ ...base, events: [{ ...event, ...patch }] });
    return renderToStaticMarkup(
      createElement(I18nextProvider, { i18n }, createElement(CacheNote, { event: data.events[0] }))
    );
  };
  const changed = render({ cache_diagnosis: compare });
  expect(changed).toContain(en.auth_usage.diagnosis.write);
  expect(changed).toContain('Message 2 changed');
  expect(changed).toContain('80 cached tokens');
  expect(changed).toContain('360 seconds');
  const hit = render({
    tokens: { ...event.tokens, cache_read: 15 },
    cache_diagnosis: { ...compare, reason: 'system' },
  });
  expect(hit).toContain(en.auth_usage.diagnosis.drop);
  expect(hit).toContain(en.auth_usage.diagnosis.system);
  const same = render({
    cache_diagnosis: { ...compare, reason: 'same', previous_ttl_seconds: 300 },
  });
  expect(same).toContain(en.auth_usage.diagnosis.same);
  expect(same).toContain('5-minute TTL');
  expect(same).toContain(en.auth_usage.diagnosis.possible);
  const fork = render({
    cache_diagnosis: {
      ...compare,
      source: 'parent',
      common_messages: 1,
      previous_finished_at: '2026-11-12T11:59:12Z',
      previous_ttl_seconds: 300,
    },
  });
  expect(fork).toContain(en.auth_usage.diagnosis.source_parent);
  expect(fork).toContain('Matching initial messages: 1');
  expect(fork).not.toContain('5-minute TTL');
  const similar = render({
    cache_diagnosis: { ...compare, message: 4, source: 'similar', common_messages: 3 },
  });
  expect(similar.split('</summary>')[0]).toContain(en.auth_usage.diagnosis.source_similar);
  expect(similar).toContain('Message 4 changed');
  expect(similar).toContain('Matching initial messages: 3');
  expect(render({ cache_diagnosis: { ...compare, source: 'session' } })).toContain(
    en.auth_usage.diagnosis.source_session
  );
  expect(() => render({ cache_diagnosis: { ...compare, source: 'invalid' } })).toThrow();
  expect(() => render({ cache_diagnosis: { ...compare, common_messages: -1 } })).toThrow();
  expect(() => render({ cache_diagnosis: { ...compare, previous_finished_at: 'bad' } })).toThrow();
  expect(normalizeCredentialUsage(base).totals.missingCacheReads).toBe(0);
  expect(
    normalizeCredentialUsage({
      ...base,
      totals: { ...base.totals, missing_cache_reads: 1 },
      models: [{ ...base.models[0], missing_cache_reads: 1 }],
    }).models[0].missingCacheReads
  ).toBe(1);
  const missing = render({
    cache_read_report: 'missing',
    cache_diagnosis: {
      ...compare,
      thinking_changed: true,
      previous_thinking_level: 'LOW',
      thinking_level: 'HIGH',
      generation_changed: true,
      previous_read_missing: true,
      previous_read: 0,
    },
  });
  expect(missing).toContain(en.auth_usage.diagnosis.missing);
  expect(missing).toContain(en.auth_usage.diagnosis.missingHint);
  expect(missing).toContain('counted as 0');
  expect(missing).not.toContain('unknown value');
  expect(missing).toContain('Thinking level LOW → HIGH');
  expect(missing).toContain(en.auth_usage.diagnosis.generationChange);
  expect(missing).toContain('Message 2 changed');
  expect(missing).toContain('had no reported cache read count');
  expect(missing).not.toContain(en.auth_usage.diagnosis.drop);
  expect(missing).not.toContain(en.auth_usage.diagnosis.explicitZero);
  expect(render({ cache_read_report: 'reported', cache_diagnosis: compare })).toContain(
    en.auth_usage.diagnosis.explicitZero
  );
  const carried = render({ cache_read_report: 'carried', tokens: base.events[0].tokens });
  expect(carried).toContain(en.auth_usage.diagnosis.carried);
  expect(carried).toContain('40 cached tokens');
  expect(carried).not.toContain(en.auth_usage.diagnosis.legacy);
  expect(render({ cache_read_report: 'reported', tokens: base.events[0].tokens })).toContain(
    en.auth_usage.diagnosis.reported
  );
  expect(() => render({ cache_read_report: 'bad' })).toThrow();
  expect(() => render({ cache_diagnosis: { ...compare, thinking_level: 'private' } })).toThrow();
  expect(render({})).toContain(en.auth_usage.diagnosis.legacy);
  expect(render({ tokens: { ...event.tokens, cache_write: 0 } })).toContain(
    en.auth_usage.diagnosis.zero
  );
  for (const reason of ['first', 'overlap', 'no_session', 'unavailable'] as const) {
    expect(render({ cache_diagnosis: { reason, previous_read: 0 } })).toContain(
      en.auth_usage.diagnosis[reason]
    );
  }
  for (const patch of [
    { failed: true },
    { additional_usage: true },
    { quality: 'unclassified' },
    { tokens: base.events[0].tokens },
  ]) {
    expect(render(patch)).toBe('');
  }
  expect(() => render({ cache_diagnosis: { ...compare, message: 0 } })).toThrow();
  expect(() => render({ cache_diagnosis: { ...compare, previous_at: 'invalid' } })).toThrow();
});

describe('standard token cost estimates', () => {
  const zero = { min: 0, max: 0 };
  const sample = {
    total_usd: { min: 4.9504014, max: 4.9504014 },
    input_usd: { min: 2.147112, max: 2.147112 },
    cache_read_usd: { min: 0.4663494, max: 0.4663494 },
    cache_write_usd: zero,
    output_usd: { min: 2.33694, max: 2.33694 },
    priced: 1,
    unknown: 0,
    incomplete: 0,
    rate_model: 'gemini-4-carbon',
  };
  test('preserves full precision and accepts history from an older server', () => {
    const old = fixture();
    expect(normalizeCredentialUsage(old).totals.estimatedCost).toBeUndefined();
    const partial = { ...sample, unknown: 1 };
    const info = normalizeCredentialUsage({
      ...old,
      pricing_revision: '2026-12-29',
      totals: { ...old.totals, estimated_cost: partial },
      models: [{ ...old.models[0], estimated_cost: partial }],
      events: [{ ...old.events[0], estimated_cost: sample }],
    });
    expect(info.pricingRevision).toBe('2026-12-29');
    expect(info.totals.estimatedCost?.unknown).toBe(1);
    expect(info.models[0].estimatedCost?.total.min).toBe(4.9504014);
    expect(info.events[0].estimatedCost?.cacheRead.min).toBe(0.4663494);
    expect(info.events[0].estimatedCost?.rateModel).toBe('gemini-4-carbon');
  });
  test('rejects negative, non-finite and inconsistent estimates', () => {
    const old = fixture();
    const normalize = (changes: object) =>
      normalizeCredentialUsage({
        ...old,
        events: [{ ...old.events[0], estimated_cost: { ...sample, ...changes } }],
      });
    for (const bad of [
      { min: -1, max: 1 },
      { min: 1, max: 0 },
      { min: 0, max: Infinity },
      { min: '1', max: 1 },
    ])
      expect(() => normalize({ total_usd: bad })).toThrow();
    expect(() => normalize({ priced: 2 })).toThrow();
  });
  test('renders USD ranges, sub-cent values, partial coverage and unpriced rows', async () => {
    const i18n = createInstance();
    await i18n.init({
      lng: 'en',
      resources: { en: { translation: en } },
      interpolation: { escapeValue: false },
    });
    const old = fixture();
    const info = normalizeCredentialUsage({
      ...old,
      totals: { ...old.totals, estimated_cost: { ...sample, incomplete: 1 } },
      events: [{ ...old.events[0], estimated_cost: sample }],
    });
    const cost = info.totals.estimatedCost!;
    const html = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(UsageCostSummary, { cost, revision: '2026-12-29' })
      )
    );
    expect(html).toContain('$4.95');
    expect(html).toContain('Priced subtotal');
    expect(html).toContain('2026-12-29');
    expect(html).toContain('1 with insufficient usage data');
    const cell = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(UsageCostCell, { cost: { ...cost, priced: 0, unknown: 1 } })
      )
    );
    expect(cell).toContain('No rate');
    expect(cell).not.toContain('$0.00');
    expect(formatCost({ min: 0.00000001, max: 0.00000001 }, 'en')).toBe('$0.00000001');
    expect(formatCost({ min: 1.23, max: 3.45 }, 'en')).toBe('$1.23 – $3.45');
  });
});

const origin = process.env.SYSTEM_TEST_ORIGIN;
const playwright = process.env.SYSTEM_TEST_PLAYWRIGHT;

test.skipIf(!origin || !playwright)(
  'Gemini omitted and explicit zero reads show 0% with distinct labels, while earlier reads survive',
  async () => {
    const { chromium } = await import(playwright!);
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
      const page = await browser.newPage({ locale: 'en-US', reducedMotion: 'reduce' });
      page.setDefaultTimeout(7000);
      const base = fixture();
      const totals = {
        ...base.totals,
        requests: 3,
        success: 3,
        failed: 0,
        success_rate: 100,
        cache_hit_rate: 10,
        missing_cache_reads: 1,
        tokens: {
          ...base.totals.tokens,
          input: 300,
          output: 150,
          cache_read: 30,
          cache_write: 0,
          reasoning: 60,
          total: 450,
        },
      };
      const events = ['missing', 'reported', 'carried'].map((report, i) => ({
        ...base.events[0],
        execution_id: report,
        model: 'gemini-4-carbon',
        failed: false,
        status_code: 200,
        error_code: '',
        cache_read_report: report,
        cache_diagnosis: i === 2 ? undefined : { reason: 'first', previous_read: 0 },
        tokens: { ...base.events[0].tokens, cache_read: i === 2 ? 30 : 0, cache_write: 0 },
      }));
      const history = {
        ...base,
        totals,
        models: [{ model: 'gemini-4-carbon', ...totals }],
        events,
        total_events: 3,
      };
      await page.route(
        '**/v8/management/**',
        (route: { request(): { url(): string }; fulfill(options: object): Promise<void> }) => {
          const path = new URL(route.request().url()).pathname;
          if (path.endsWith('/usage/credentials')) return route.fulfill({ json: history });
          if (path.endsWith('/credentials'))
            return route.fulfill({
              json: {
                files: [
                  {
                    name: 'Vertex-Fixture.json',
                    auth_index: base.auth_index,
                    type: 'vertex',
                    status: 'active',
                  },
                ],
              },
            });
          return route.fulfill({ json: {} });
        }
      );
      await page.goto(`${origin}/#/auth-files`);
      await page.locator('input[type=password]').first().fill('fixture');
      await page.getByRole('button', { name: 'Login', exact: true }).click();
      await page.getByRole('button', { name: /View usage for Vertex-Fixture/ }).click();
      const rows = page.getByRole('table', { name: en.auth_usage.events }).locator('tbody tr');
      await rows.first().waitFor();
      for (const [i, label, rate, read] of [
        [0, en.auth_usage.diagnosis.missing, '0%', '0'],
        [1, en.auth_usage.diagnosis.explicitZero, '0%', '0'],
        [2, en.auth_usage.diagnosis.carried, '30%', '30'],
      ] as const) {
        const cells = await rows.nth(i).getByRole('cell').allInnerTexts();
        expect(cells[3]).toContain(label);
        expect(cells[5]).toBe(rate);
        expect(cells[8]).toBe(read);
      }
    } finally {
      await browser.close();
    }
  },
  30_000
);
