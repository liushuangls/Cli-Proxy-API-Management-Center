import type { USDRange } from '@/services/api/usageHistory';

export function formatCost(range: USDRange, locale: string): string {
  const amount = (n: number) => {
    // Avoid rounding non-zero, sub-cent requests down to $0.00.
    const digits =
      n === 0 || n >= 1
        ? 2
        : n >= 0.01
          ? 4
          : Math.min(9, Math.max(6, 2 - Math.floor(Math.log10(n))));
    const fmt = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: 'USD',
      currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: 2,
      maximumFractionDigits: digits,
    });
    return fmt.format(n);
  };
  const low = amount(range.min);
  if (range.min === range.max) return low;
  const high = amount(range.max);
  return low === high ? low : low + ' – ' + high;
}
