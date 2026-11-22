import type { OpenAIProviderConfig, ProviderKeyConfig } from '@/types';
import { hasDisableAllModelsRule } from '@/components/providers/utils';
import { maskApiKey } from '@/utils/format';
import { isMultiProtocolSponsorBrand } from './sponsorDefinitions';
import type { ProviderResource, SponsorProviderRaw } from './types';

export type ProviderCredential = {
  id?: string;
  index?: string;
  label: string;
  disabled: boolean;
};

export function getProviderCredentials(resource: ProviderResource): ProviderCredential[] {
  const items: ProviderCredential[] = [];
  function add(
    config: { authId?: string; authIndex?: string; apiKey?: string },
    protocol: string,
    disabled: boolean
  ) {
    const mask = config.apiKey ? maskApiKey(config.apiKey) : '';
    items.push({
      id: config.authId,
      index: config.authIndex,
      disabled,
      label: [protocol, `#${items.length + 1}`, mask].filter(Boolean).join(' · '),
    });
  }
  function openAI(config: OpenAIProviderConfig) {
    const entries = config.apiKeyEntries?.length ? config.apiKeyEntries : [config];
    for (const entry of entries) add(entry, 'OpenAI', config.disabled === true);
  }
  if (isMultiProtocolSponsorBrand(resource.brand)) {
    const raw = resource.raw as SponsorProviderRaw;
    for (const { config } of raw.openai) openAI(config);
    for (const protocol of ['claude', 'codex', 'gemini'] as const) {
      for (const { config } of raw[protocol])
        add(config, protocol, hasDisableAllModelsRule(config.excludedModels));
    }
  } else if (resource.brand === 'openaiCompatibility') {
    openAI(resource.raw as OpenAIProviderConfig);
  } else {
    add(resource.raw as ProviderKeyConfig, '', resource.disabled);
  }
  return items;
}
