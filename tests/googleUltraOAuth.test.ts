import { expect, spyOn, test } from 'bun:test';
import { OAUTH_PROVIDERS, supportsManualCallback } from '@/features/oauth/providers';
import { apiClient } from '@/services/api/client';
import { oauthApi } from '@/services/api/oauth';
import { runVisualConfig } from './helpers/visualConfig';
import { ConfigDraftConflictError } from '@/services/api/configPatch';

test('Google(SIWG) starts in web UI mode and submits the full Google AI Ultra callback', async () => {
  const cards = OAUTH_PROVIDERS.filter(({ id }) => id === 'google-ultra');
  expect(cards).toHaveLength(1);
  const [card] = cards;
  expect(card?.flow).toBe('browser');
  expect(supportsManualCallback(card!)).toBe(true);
  const get = spyOn(apiClient, 'get').mockResolvedValue({
    url: 'https://example.invalid/',
    state: 'fixture',
  });
  const post = spyOn(apiClient, 'post').mockResolvedValue({ status: 'ok' });
  try {
    const redirectUrl = 'http://localhost:8787/oauth2callback?code=fixture&state=fixture';
    await oauthApi.startAuth('google-ultra');
    expect(get).toHaveBeenCalledWith('/oauth/auth-url', {
      params: { provider: 'google-ultra', is_webui: true },
    });
    await oauthApi.submitCallback('google-ultra', redirectUrl);
    expect(post).toHaveBeenCalledWith(
      '/oauth/callback',
      { provider: 'google-ultra', redirect_url: redirectUrl },
      undefined
    );
  } finally {
    get.mockRestore();
    post.mockRestore();
  }
});

test('a Google Ultra field shared through a YAML anchor cannot overwrite other configuration', () => {
  const yaml =
    'client_defaults: &common {client-id: shared, client-secret: sample, client-version: app/1}\noauth: {providers: {google-ultra: *common}}\n';
  const editor = runVisualConfig(yaml, [{ googleUltraClientSecret: 'changed' }]);
  expect(() => editor.applyVisualChangesToYaml(yaml)).toThrow(ConfigDraftConflictError);
});
