import { expect, test } from 'bun:test';
import { buildNativeSections } from '../src/features/providers/nativeSections';
import { normalizeConfigResponse, normalizeProviderGroups } from '../src/services/api/transformers';
import {
  openaiToResource,
  claudeToResource,
  kimiToResource,
} from '../src/features/providers/adapters';
import {
  getProviderCredentials,
  providerActivityKey,
} from '../src/features/providers/providerCredentials';
import type { OpenAIProviderConfig, ProviderKeyConfig } from '../src/types';

test('provider activities use the read-only identities of every key and keyless group', () => {
  const configs = normalizeProviderGroups(
    [
      {
        name: 'team',
        'base-url': 'http://fixture',
        keys: [
          { 'api-key': 'fixture-one-secret', auth_index: 'shared', auth_id: 'one' },
          { 'api-key': 'fixture-two-secret', auth_index: 'shared', auth_id: 'two' },
        ],
      },
      {
        name: 'local',
        'base-url': 'http://keyless',
        keys: [],
        auth_index: 'local-index',
        auth_id: 'local-id',
        disabled: true,
      },
    ],
    'openai-compatibility'
  ) as OpenAIProviderConfig[];
  const keys = getProviderCredentials(openaiToResource(configs[0], 0));
  expect(keys.map((c) => [c.id, c.index])).toEqual([
    ['one', 'shared'],
    ['two', 'shared'],
  ]);
  expect(keys.every((c) => !c.label.includes('fixture'))).toBe(true);
  expect(getProviderCredentials(openaiToResource(configs[1], 1))[0]).toMatchObject({
    id: 'local-id',
    index: 'local-index',
    disabled: true,
  });
  const [claude] = normalizeProviderGroups([
    {
      'base-url': 'http://claude',
      keys: [
        {
          'api-key': 'fixture-key',
          auth_index: 'claude-idx',
          auth_id: 'claude-id',
          'excluded-models': ['*'],
        },
      ],
    },
  ]) as ProviderKeyConfig[];
  expect(getProviderCredentials(claudeToResource(claude, 0))[0]).toMatchObject({
    id: 'claude-id',
    disabled: true,
  });
  const sponsor = kimiToResource({
    claude: [{ config: claude, index: 0 }],
    openai: [{ config: configs[0], index: 0 }],
    codex: [],
    gemini: [],
  });
  expect(getProviderCredentials(sponsor!).map((c) => c.id)).toEqual(['one', 'two', 'claude-id']);
});

test('native cards keep every key in the selected connection and isolate sibling connections', () => {
  const config = normalizeConfigResponse({
    'api-keys': {
      claude: [
        {
          name: 'first',
          keys: [
            { 'api-key': 'first-long-key', auth_id: 'a', auth_index: '1' },
            {
              'api-key': 'second-long-key',
              auth_id: 'b',
              auth_index: '2',
              'excluded-models': ['*'],
            },
          ],
        },
        { name: 'second', keys: [{ 'api-key': 'third-long-key', auth_id: 'c', auth_index: '3' }] },
      ],
    },
  });
  const cards = buildNativeSections(
    config,
    'claude',
    (config.claudeApiKeys ?? []).map(claudeToResource)
  );
  expect(cards).toHaveLength(2);
  const replaced = { ...cards[0], members: cards[1].members };
  expect(providerActivityKey(replaced)).not.toBe(providerActivityKey(cards[0]));
  expect(providerActivityKey({ ...cards[0] })).toBe(providerActivityKey(cards[0]));
  const first = getProviderCredentials(cards[0]);
  expect(first.map((key) => [key.id, key.index, key.disabled])).toEqual([
    ['a', '1', false],
    ['b', '2', true],
  ]);
  expect(first.map((key) => key.label.split(' ')[0])).toEqual(['#1', '#2']);
  expect(getProviderCredentials(cards[1]).map((key) => key.id)).toEqual(['c']);
});
