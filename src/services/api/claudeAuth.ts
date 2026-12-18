import { hasHeader } from '@/utils/headers';

export const claudeAuthFields = ['ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY'] as const;
export type ClaudeAuthField = (typeof claudeAuthFields)[number] | '';

export function readClaudeAuthField(value: unknown): ClaudeAuthField {
  return claudeAuthFields.find((field) => field === value) ?? '';
}

// Keep in sync with IsAnthropicUpstreamURL and applyClaudeCredentialHeaders.
export function buildClaudeProbeHeaders(
  endpoint: string,
  custom: Record<string, string>,
  apiKey?: string,
  authIndex?: string,
  field?: ClaudeAuthField
) {
  const headers = { ...custom };
  if (!hasHeader(headers, 'anthropic-version')) headers['anthropic-version'] = '2023-06-01';
  const credentials = Object.entries(headers).filter(([name]) =>
    ['authorization', 'x-api-key'].includes(name.toLowerCase())
  );
  if (!field && credentials.length) return headers;
  const key = apiKey?.trim() || (authIndex?.trim() ? '$TOKEN$' : '');
  if (field) {
    for (const [name] of credentials) delete headers[name];
  }
  if (!key) return headers;
  const official = /^https:\/\/api\.anthropic\.com(?::443)?\//i.test(endpoint);
  if (field ? field === 'ANTHROPIC_API_KEY' : official) {
    headers['x-api-key'] = key;
  } else {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}
