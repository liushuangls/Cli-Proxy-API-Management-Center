import type { OpenAIProviderConfig, ProviderKeyConfig } from '@/types';
import { hasDisableAllModelsRule } from '@/components/providers/utils';
import { maskApiKey } from '@/utils/format';
import { isMultiProtocolSponsorBrand } from './sponsorDefinitions';
import type { NativeSection, ProviderResource, SponsorProviderRaw } from './types';

export type ProviderCredential = {
  id?: string;
  index?: string;
  label: string;
  disabled: boolean;
};

export type ProviderActivityTarget = ProviderResource | NativeSection;

export function getProviderCredentials(resource: ProviderActivityTarget): ProviderCredential[] {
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
  if ('members' in resource) {
    for (const member of resource.members) {
      add(member.raw as ProviderKeyConfig, '', member.disabled);
    }
  } else if (isMultiProtocolSponsorBrand(resource.brand)) {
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

// A refresh can replace a connection at the same group index. Never retarget an open sheet.
export function providerActivityKey(target: ProviderActivityTarget): string {
  return JSON.stringify([
    'members' in target ? target.source.groupIndex : target.id,
    getProviderCredentials(target).map(({ id, index }) => [id, index]),
  ]);
}
