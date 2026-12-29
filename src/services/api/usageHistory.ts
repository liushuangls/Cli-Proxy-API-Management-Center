import { apiClient } from './client';
import { isRecord } from '@/utils/helpers';

export type UsageRange = '24h' | '7d' | '30d';
export type UsageQuery = {
  range: UsageRange;
  page: number;
  from?: string;
  to?: string;
};

export type UsageTokens = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
  total: number;
  unclassified: number;
};

export type USDRange = { min: number; max: number };
export type UsageCost = {
  total: USDRange;
  input: USDRange;
  cacheRead: USDRange;
  cacheWrite: USDRange;
  output: USDRange;
  priced: number;
  unknown: number;
  incomplete: number;
  rateModel?: string;
};

export type UsageStats = {
  estimatedCost?: UsageCost;
  requests: number;
  success: number;
  failed: number;
  successRate: number | null;
  cacheHitRate: number | null;
  additionalEvents: number;
  uncertainEvents: number;
  missingCacheReads: number;
  tokens: UsageTokens;
};

const reasons = [
  'first',
  'no_session',
  'overlap',
  'unavailable',
  'system',
  'tools',
  'message',
  'shorter',
  'cache_key',
  'same',
] as const;
const comparisonSources = ['session', 'parent', 'similar'] as const;
const readReports = ['missing', 'reported', 'carried'] as const;
const thinkingLevels = ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH'] as const;
export type CacheDiagnosis = {
  thinkingChanged?: boolean;
  generationChanged?: boolean;
  previousReadMissing?: boolean;
  previousThinkingLevel?: (typeof thinkingLevels)[number];
  thinkingLevel?: (typeof thinkingLevels)[number];
  source?: (typeof comparisonSources)[number];
  commonMessages?: number;
  previousFinishedAt?: string;
  reason: (typeof reasons)[number];
  previousAt?: string;
  previousRead: number;
  previousTTLSeconds?: number;
  message?: number;
};

export type UsageEvent = {
  estimatedCost?: UsageCost;
  cacheReadReport?: (typeof readReports)[number];
  cacheDiagnosis?: CacheDiagnosis;
  executionId: string;
  traceId: string;
  timestamp: string;
  model: string;
  alias: string;
  responseModel: string;
  additionalUsage: boolean;
  failed: boolean;
  statusCode: number;
  errorCode: string;
  latencyMs: number;
  quality: string;
  tokens: UsageTokens;
};

export type CredentialUsage = {
  pricingRevision?: string;
  authIndex: string;
  from: string;
  to: string;
  availableSince: string;
  retentionDays: number;
  totals: UsageStats;
  models: Array<UsageStats & { model: string }>;
  events: UsageEvent[];
  page: number;
  pageSize: number;
  totalEvents: number;
};

const invalid = (): never => {
  throw new Error('Invalid credential usage response');
};
const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : invalid());
const text = (value: unknown): string => (typeof value === 'string' ? value : invalid());
const count = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : invalid();
const flag = (value: unknown): boolean => (typeof value === 'boolean' ? value : invalid());
const timestamp = (value: unknown): string => {
  const result = text(value);
  return Number.isFinite(Date.parse(result)) ? result : invalid();
};

function optionalEnum<T extends string>(value: unknown, choices: readonly T[]): T | undefined {
  if (value == null) return undefined;
  return choices.find((option) => option === value) ?? invalid();
}

function normalizeDiagnosis(value: unknown): CacheDiagnosis | undefined {
  if (value == null) return undefined;
  const raw = record(value);
  const reason = reasons.find((code) => code === raw.reason);
  if (!reason) return invalid();
  const previousAt = raw.previous_at == null ? undefined : timestamp(raw.previous_at);
  const source = optionalEnum(raw.source, comparisonSources);
  const commonMessages = raw.common_messages == null ? undefined : count(raw.common_messages);
  const previousFinishedAt =
    raw.previous_finished_at == null ? undefined : timestamp(raw.previous_finished_at);
  if (source && !previousAt) return invalid();
  if (
    previousFinishedAt &&
    (!previousAt || Date.parse(previousFinishedAt) < Date.parse(previousAt))
  )
    return invalid();
  const message = raw.message == null ? undefined : count(raw.message);
  const previousRead = count(raw.previous_read);
  const comparable = !['first', 'no_session', 'overlap', 'unavailable'].includes(reason);
  if (comparable !== Boolean(previousAt) || (reason === 'message' && !message)) return invalid();
  return {
    reason,
    source,
    commonMessages,
    previousFinishedAt,
    thinkingChanged: flag(raw.thinking_changed ?? false),
    generationChanged: flag(raw.generation_changed ?? false),
    previousReadMissing: flag(raw.previous_read_missing ?? false),
    previousThinkingLevel: optionalEnum(raw.previous_thinking_level, thinkingLevels),
    thinkingLevel: optionalEnum(raw.thinking_level, thinkingLevels),
    previousAt,
    previousRead,
    message,
    previousTTLSeconds:
      raw.previous_ttl_seconds == null ? undefined : count(raw.previous_ttl_seconds),
  };
}

const tokens = (value: unknown): UsageTokens => {
  const raw = record(value);
  const result = {
    input: count(raw.input),
    output: count(raw.output),
    cacheRead: count(raw.cache_read),
    cacheWrite: count(raw.cache_write),
    reasoning: count(raw.reasoning),
    total: count(raw.total),
    unclassified: count(raw.unclassified),
  };
  if (
    result.total !== result.input + result.output + result.unclassified ||
    result.cacheRead + result.cacheWrite > result.input ||
    result.reasoning > result.output
  )
    invalid();
  return result;
};

function usdRange(value: unknown): USDRange {
  const { min, max } = record(value);
  if (
    typeof min !== 'number' ||
    typeof max !== 'number' ||
    !Number.isFinite(min) ||
    !Number.isFinite(max) ||
    min < 0 ||
    max < min
  )
    return invalid();
  return { min, max };
}

function cost(value: unknown, events: number): UsageCost | undefined {
  // Older servers do not send estimates. Keep their original token tables usable.
  if (value === undefined) return undefined;
  const raw = record(value);
  const result: UsageCost = {
    priced: count(raw.priced),
    unknown: count(raw.unknown),
    incomplete: count(raw.incomplete),
    total: usdRange(raw.total_usd),
    input: usdRange(raw.input_usd),
    output: usdRange(raw.output_usd),
    cacheRead: usdRange(raw.cache_read_usd),
    cacheWrite: usdRange(raw.cache_write_usd),
    rateModel: raw.rate_model === undefined ? undefined : text(raw.rate_model),
  };
  if (result.priced + result.unknown + result.incomplete !== events) return invalid();
  return result;
}

const stats = (value: unknown): UsageStats => {
  const raw = record(value);
  const result: UsageStats = {
    requests: count(raw.requests),
    success: count(raw.success),
    failed: count(raw.failed),
    successRate: null,
    cacheHitRate: null,
    additionalEvents: count(raw.additional_events),
    uncertainEvents: count(raw.uncertain_events),
    missingCacheReads: count(raw.missing_cache_reads ?? 0),
    tokens: tokens(raw.tokens),
  };
  result.estimatedCost = cost(raw.estimated_cost, result.requests + result.additionalEvents);
  if (result.requests !== result.success + result.failed) invalid();
  if (result.tokens.input === 0) {
    if (raw.cache_hit_rate !== null) invalid();
  } else {
    if (
      typeof raw.cache_hit_rate !== 'number' ||
      !Number.isFinite(raw.cache_hit_rate) ||
      Math.abs(raw.cache_hit_rate - (result.tokens.cacheRead / result.tokens.input) * 100) > 0.00001
    )
      invalid();
    result.cacheHitRate = raw.cache_hit_rate as number;
  }
  if (result.requests === 0) {
    if (raw.success_rate !== null) invalid();
  } else {
    if (
      typeof raw.success_rate !== 'number' ||
      !Number.isFinite(raw.success_rate) ||
      Math.abs(raw.success_rate - (result.success / result.requests) * 100) > 0.00001
    )
      invalid();
    result.successRate = raw.success_rate as number;
  }
  return result;
};

export function normalizeCredentialUsage(
  value: unknown,
  providerIds?: readonly string[]
): CredentialUsage {
  const raw = record(value);
  if (!Array.isArray(raw.models) || !Array.isArray(raw.events)) invalid();
  const models = (raw.models as unknown[]).map((value) => {
    const model = record(value);
    return { ...stats(model), model: text(model.model) };
  });
  const events = (raw.events as unknown[]).map((value): UsageEvent => {
    const event = record(value);
    return {
      estimatedCost: cost(event.estimated_cost, 1),
      executionId: text(event.execution_id),
      cacheDiagnosis: normalizeDiagnosis(event.cache_diagnosis),
      cacheReadReport: optionalEnum(event.cache_read_report, readReports),
      traceId: text(event.trace_id),
      timestamp: timestamp(event.timestamp),
      model: text(event.model),
      alias: text(event.alias),
      responseModel: text(event.response_model),
      additionalUsage: flag(event.additional_usage),
      failed: flag(event.failed),
      statusCode: count(event.status_code),
      errorCode: text(event.error_code),
      latencyMs: count(event.latency_ms),
      quality: text(event.quality),
      tokens: tokens(event.tokens),
    };
  });
  if (
    providerIds &&
    (!Array.isArray(raw.auth_ids) ||
      raw.auth_ids.length !== providerIds.length ||
      !raw.auth_ids.every((id, i) => id === providerIds[i]))
  )
    invalid();
  const result: CredentialUsage = {
    pricingRevision: raw.pricing_revision === undefined ? undefined : text(raw.pricing_revision),
    authIndex: providerIds && raw.auth_index === undefined ? '' : text(raw.auth_index),
    from: timestamp(raw.from),
    to: timestamp(raw.to),
    availableSince: timestamp(raw.available_since),
    retentionDays: count(raw.retention_days),
    totals: stats(raw.totals),
    models,
    events,
    page: count(raw.page),
    pageSize: count(raw.page_size),
    totalEvents: count(raw.total_events),
  };
  if (result.page < 1 || result.pageSize < 1 || result.retentionDays < 1) invalid();
  return result;
}

export async function getCredentialUsage(
  scope: string | readonly string[],
  query: UsageQuery,
  signal: AbortSignal
): Promise<CredentialUsage> {
  const revision = apiClient.getConnectionRevision();
  const client = apiClient.captureConnection();
  const params = new URLSearchParams({
    page: String(query.page),
    page_size: '25',
    ...(query.from && query.to ? { from: query.from, to: query.to } : { range: query.range }),
  });
  if (typeof scope === 'string') params.set('auth_index', scope);
  else for (const id of scope) params.append('auth_id', id);
  const raw = await client.get<unknown>('/observability/usage/credentials', { signal, params });
  if (revision !== apiClient.getConnectionRevision()) {
    throw new DOMException('The management connection changed.', 'AbortError');
  }
  const result = normalizeCredentialUsage(raw, typeof scope === 'string' ? undefined : scope);
  if (typeof scope === 'string' && result.authIndex !== scope) invalid();
  return result;
}
