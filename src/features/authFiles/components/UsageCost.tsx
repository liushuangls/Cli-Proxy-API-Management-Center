import { useTranslation } from 'react-i18next';
import type { UsageCost } from '@/services/api/usageHistory';
import { formatCost } from '../usageCostFormat';
import styles from './UsageCost.module.scss';

const parts = ['input', 'cacheRead', 'cacheWrite', 'output'] as const;
const key = 'auth_usage.cost.';
const sources = [
  ['gemini-', 'https://cloud.google.com/model-garden/pricing'],
  ['gpt-', 'https://developers.openai.com/api/docs/pricing'],
  ['o', 'https://developers.openai.com/api/docs/pricing'],
  ['claude-', 'https://platform.claude.com/docs/en/about-claude/pricing'],
  ['deepseek-', 'https://api-docs.deepseek.com/quick_start/pricing/'],
] as const;

function Breakdown({ cost }: { cost: UsageCost }) {
  const { t, i18n } = useTranslation();
  return (
    <dl className={styles.parts}>
      {parts.map((part) => (
        <div key={part}>
          <dt>{t(key + part)}</dt>
          <dd>{formatCost(cost[part], i18n.language)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Coverage({ cost }: { cost: UsageCost }) {
  const { t } = useTranslation();
  if (!cost.incomplete && !cost.unknown) return null;
  return (
    <div className={styles.warning}>
      {t(key + 'coverage', {
        priced: cost.priced,
        unknown: cost.unknown,
        incomplete: cost.incomplete,
      })}
    </div>
  );
}

export function UsageCostSummary({ cost, revision }: { cost: UsageCost; revision?: string }) {
  const { t, i18n } = useTranslation();
  return (
    <section className={styles.summary} aria-label={t(key + 'title')}>
      <div className={styles.grid}>
        <div className={styles.total}>
          <span>
            {t(key + (cost.priced && (cost.incomplete || cost.unknown) ? 'subtotal' : 'title'))}
          </span>
          <strong>{cost.priced ? formatCost(cost.total, i18n.language) : '—'}</strong>
        </div>
        {cost.priced > 0 && <Breakdown cost={cost} />}
      </div>
      <Coverage cost={cost} />
      <div className={styles.note}>
        {t(key + 'basis', { date: revision ?? '—' })}
        {cost.total.min < cost.total.max && ' ' + t(key + 'interval')}
      </div>
    </section>
  );
}

export function UsageCostCell({ cost }: { cost?: UsageCost }) {
  const { t, i18n } = useTranslation();
  if (!cost) return <>—</>;
  if (!cost.priced)
    return (
      <span className={styles.unavailable}>
        {t(key + (cost.unknown ? 'unknown' : 'incomplete'))}
      </span>
    );
  const href = cost.rateModel
    ? sources.find(([prefix]) => cost.rateModel?.startsWith(prefix))?.[1]
    : undefined;
  return (
    <details className={styles.details}>
      <summary>
        {formatCost(cost.total, i18n.language)}
        {cost.incomplete + cost.unknown > 0 && <small>{t(key + 'partial')}</small>}
      </summary>
      {cost.rateModel && (
        <div className={styles.rateModel}>{t(key + 'model', { model: cost.rateModel })}</div>
      )}
      <Breakdown cost={cost} />
      <Coverage cost={cost} />
      {href && (
        <a href={href} target="_blank" rel="noreferrer">
          {t(key + 'source')}
        </a>
      )}
    </details>
  );
}
