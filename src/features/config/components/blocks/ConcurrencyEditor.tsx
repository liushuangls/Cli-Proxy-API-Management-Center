import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { authFilesApi } from '@/services/api/authFiles';
import { useAuthStore } from '@/stores/useAuthStore';
import type { RequestConcurrency } from '@/types/visualConfig';
import { validLimit } from '../../requestConcurrency';
import styles from './ConcurrencyEditor.module.scss';

type Props = {
  value: RequestConcurrency;
  disabled: boolean;
  onChange: (value: RequestConcurrency) => void;
};
const prefix = 'config_management.visual.concurrency.';
const groupLabel = (p: RequestConcurrency['providers'][number]) =>
  p.family + ' #' + (p.index + 1) + (p.name ? ' · ' + p.name : '');

export function ConcurrencyEditor({ value, disabled, onChange }: Props) {
  const { t } = useTranslation();
  const apiBase = useAuthStore((s) => s.apiBase);
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<{ base: string; names: string[]; error?: boolean }>();
  useEffect(() => {
    if (!open || disabled) return;
    let live = true;
    authFilesApi
      .list()
      .then(({ files }) => {
        if (live)
          setSource({
            base: apiBase,
            names: [...new Set(files.map((x) => x.name).filter(Boolean))].sort(),
          });
      })
      .catch(() => {
        if (live) setSource({ base: apiBase, names: [], error: true });
      });
    return () => {
      live = false;
    };
  }, [apiBase, open, disabled]);

  const row = (
    id: string,
    label: string,
    limit: string,
    change: (limit: string) => void,
    remove?: () => void
  ) => (
    <div key={id} className={styles.row}>
      <span className={styles.name}>{label}</span>
      <div className={styles.count}>
        <Input
          type="number"
          min={0}
          step={1}
          max={1000000}
          disabled={disabled}
          value={limit}
          aria-label={label + ' · ' + t(prefix + 'limit')}
          aria-invalid={!validLimit(limit)}
          onChange={(event) => change(event.target.value)}
        />
      </div>
      {remove && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={disabled}
          aria-label={label + ' · ' + t(prefix + 'reset')}
          onClick={remove}
        >
          {t(prefix + 'reset')}
        </Button>
      )}
    </div>
  );
  const available = (source?.base === apiBase ? source.names : []).filter(
    (name) => !value.files.some((x) => x.name === name)
  );
  const connections = value.providers.flatMap((p, i) =>
    p.limit !== undefined ? [] : [{ value: String(i), label: groupLabel(p) }]
  );
  const updateProvider = (idx: number, limit?: string) =>
    onChange({
      ...value,
      providers: value.providers.map((p, i) => (i === idx ? { ...p, limit } : p)),
    });
  const total = value.files.length + value.providers.filter((p) => p.limit !== undefined).length;
  return (
    <div className={styles.editor}>
      <p className={styles.hint}>{t(prefix + 'hint')}</p>
      <div className={styles.head}>
        <span>{t(prefix + 'scope')}</span>
        <span>{t(prefix + 'limit')}</span>
      </div>
      {(['global', 'perFile', 'perProvider'] as const).map((key) =>
        row(key, t(prefix + key), value[key], (limit) => onChange({ ...value, [key]: limit }))
      )}
      <details className={styles.details} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>
          {t(prefix + 'overrides')} · {total}
        </summary>
        <p className={styles.hint}>{t(prefix + 'overrideHint')}</p>
        <div className={styles.add}>
          <Select
            fullWidth
            value=""
            disabled={disabled || available.length === 0}
            ariaLabel={t(prefix + 'addFile')}
            placeholder={t(prefix + 'addFile')}
            options={available.map((name) => ({ label: name, value: name }))}
            onChange={(name) =>
              onChange({ ...value, files: [...value.files, { name, limit: value.perFile }] })
            }
          />
          <Select
            fullWidth
            value=""
            disabled={disabled || connections.length === 0}
            ariaLabel={t(prefix + 'addProvider')}
            placeholder={t(prefix + 'addProvider')}
            options={connections}
            onChange={(i) => updateProvider(Number(i), value.perProvider)}
          />
        </div>
        {source?.base === apiBase && source.error && <p role="alert">{t(prefix + 'failed')}</p>}
        {value.files.map((file, i) =>
          row(
            'file:' + file.name,
            file.name,
            file.limit,
            (limit) =>
              onChange({
                ...value,
                files: value.files.map((entry, j) => (i === j ? { ...entry, limit } : entry)),
              }),
            () => onChange({ ...value, files: value.files.filter((_, j) => i !== j) })
          )
        )}
        {value.providers.map(
          (p, i) =>
            p.limit !== undefined &&
            row(
              'provider:' + i,
              groupLabel(p),
              p.limit,
              (limit) => updateProvider(i, limit),
              () => updateProvider(i)
            )
        )}
      </details>
    </div>
  );
}
