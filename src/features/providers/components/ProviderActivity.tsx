import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { CredentialTryoutChat } from '@/features/authFiles/components/AuthFileTryoutSheet';
import { CredentialUsageSheet } from '@/features/authFiles/components/AuthFileUsageSheet';
import { getProviderCredentials } from '../providerCredentials';
import type { ProviderActivityTarget } from '../providerCredentials';
import styles from './ProviderActivity.module.scss';

export type ProviderAction = 'tryout' | 'usage';
export type OpenProviderAction = (resource: ProviderActivityTarget, action: ProviderAction) => void;

export function ProviderActivityButtons({
  resource,
  disabled,
  onOpen,
  onConfigure,
}: {
  resource: ProviderActivityTarget;
  disabled?: boolean;
  onOpen: OpenProviderAction;
  onConfigure?: () => void;
}) {
  const { t } = useTranslation();
  const credentials = getProviderCredentials(resource);
  const label = 'members' in resource ? resource.name : resource.name || resource.identifier;
  const empty = credentials.length === 0;
  const complete = !empty && credentials.every((c) => c.id && c.index);
  const canTry = credentials.some((c) => c.id && c.index && !c.disabled);
  return (
    <>
      {empty && onConfigure && (
        <div className={styles.setup}>
          <span>{t('providersPage.activity.empty')}</span>
          <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={onConfigure}>
            {t('providersPage.groupActions.append')}
          </Button>
        </div>
      )}
      <Button
        size="sm"
        variant="secondary"
        disabled={disabled || !canTry}
        aria-label={t('auth_tryout.open', { name: label })}
        title={t(
          canTry
            ? 'auth_tryout.title'
            : empty
              ? 'providersPage.activity.empty'
              : credentials.every((c) => c.disabled)
                ? 'auth_tryout.disabled'
                : 'providersPage.activity.unavailable'
        )}
        onClick={() => onOpen(resource, 'tryout')}
      >
        {t('auth_tryout.title')}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={disabled || !complete}
        aria-label={t('auth_usage.open', { name: label })}
        title={t(
          complete
            ? 'auth_usage.title'
            : empty
              ? 'providersPage.activity.empty'
              : 'providersPage.activity.unavailable'
        )}
        onClick={() => onOpen(resource, 'usage')}
      >
        {t('auth_usage.title')}
      </Button>
    </>
  );
}

export function ProviderActivitySheet({
  resource,
  action,
  open,
  onClose,
}: {
  resource: ProviderActivityTarget;
  action: ProviderAction;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const credentials = useMemo(() => getProviderCredentials(resource), [resource]);
  const ids = useMemo(
    () => Array.from(new Set(credentials.flatMap((c) => (c.id ? [c.id] : [])))).sort(),
    [credentials]
  );
  const [picked, setPicked] = useState('');
  const label = 'members' in resource ? resource.name : resource.name || resource.identifier;
  if (action === 'usage') {
    return (
      <CredentialUsageSheet
        scope={open && credentials.every((c) => c.id && c.index) && ids.length ? ids : null}
        label={label}
        onClose={onClose}
      />
    );
  }
  const options = credentials.filter((c) => c.id && c.index && !c.disabled);
  const target = options.find((c) => c.id === picked) ?? options[0];
  if (!target?.id || !target.index) return null;
  const credentialPicker =
    options.length > 1 ? (
      <label>
        {t('providersPage.activity.credential')}
        <Select
          ariaLabel={t('providersPage.activity.credential')}
          value={target.id}
          options={options.map((c) => ({ value: c.id!, label: c.label }))}
          onChange={setPicked}
        />
      </label>
    ) : undefined;
  return (
    <CredentialTryoutChat
      key={target.id}
      authIndex={target.index}
      authId={target.id}
      label={label}
      credentialPicker={credentialPicker}
      open={open}
      onClose={onClose}
    />
  );
}
