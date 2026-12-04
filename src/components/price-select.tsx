import { priceLabel } from '@/lib/format';

const TIERS = [1, 2, 3, 4] as const;

/**
 * An option's price tier, $ to $$$$, or unknown. Voters' "most I'll spend" limits only
 * rule out options that have a price, so hosts are nudged to set one but never forced.
 */
export function PriceSelect({
  value,
  onChange,
  label,
  className = '',
}: {
  value: number | null;
  onChange: (tier: number | null) => void;
  label: string;
  className?: string;
}) {
  return (
    <span className={`relative inline-flex shrink-0 ${className}`}>
      <select
        aria-label={label}
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}
        className="min-h-11 cursor-pointer appearance-none rounded-full border-[1.5px] border-line-strong bg-surface-sunken py-0 pr-8 pl-3 text-sm font-semibold text-ink hover:border-ink"
      >
        <option value="">Price?</option>
        {TIERS.map((tier) => (
          <option key={tier} value={tier}>
            {priceLabel(tier)}
          </option>
        ))}
      </select>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted"
      >
        ▾
      </span>
    </span>
  );
}
