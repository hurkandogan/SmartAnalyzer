const EUR_FMT = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const EUR_COMPACT_FMT = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export function formatEur(val: number): string {
  return EUR_FMT.format(Number(val) || 0);
}

export function formatCompactEur(val: number): string {
  return EUR_COMPACT_FMT.format(Number(val) || 0);
}

export function fmtPct(
  val: number | string | null | undefined,
  showPlus = true,
  digits = 2,
): string {
  if (val === null || val === undefined || isNaN(Number(val))) return '—';
  const n = Number(val);
  const sign = showPlus && n > 0 ? '+' : '';
  return `${sign}${n.toFixed(digits)}%`;
}

export function fmtCryptoPrice(val: number | null | undefined): string {
  if (val === null || val === undefined || isNaN(Number(val))) return '—';
  const p = Number(val);
  if (p >= 1000) {
    return `$${p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (p >= 10) return `$${p.toFixed(2)}`;
  if (p >= 1) return `$${p.toFixed(3)}`;
  if (p >= 0.01) return `$${p.toFixed(4)}`;
  return `$${p.toFixed(6)}`;
}

export function fmtCompactUsd(val: number | null | undefined): string {
  if (!val) return '—';
  if (val >= 1e12) return `$${(val / 1e12).toFixed(2)}T`;
  if (val >= 1e9) return `$${(val / 1e9).toFixed(1)}B`;
  return `$${(val / 1e6).toFixed(0)}M`;
}

export const TRAFFIC_LIGHT_STYLES: Record<
  string,
  {
    dot: string;
    badge: string;
    border: string;
    bg: string;
    text: string;
    label: string;
  }
> = {
  green: {
    dot: 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.9)]',
    badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35',
    border: 'border-emerald-500/30',
    bg: 'bg-emerald-500/[0.06]',
    text: 'text-emerald-400',
    label: 'GREEN LIGHT',
  },
  yellow: {
    dot: 'bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.9)]',
    badge: 'bg-amber-500/15 text-amber-400 border-amber-500/35',
    border: 'border-amber-500/30',
    bg: 'bg-amber-500/[0.06]',
    text: 'text-amber-400',
    label: 'YELLOW LIGHT',
  },
  red: {
    dot: 'bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.9)]',
    badge: 'bg-rose-500/15 text-rose-400 border-rose-500/35',
    border: 'border-rose-500/30',
    bg: 'bg-rose-500/[0.06]',
    text: 'text-rose-400',
    label: 'RED LIGHT',
  },
};
