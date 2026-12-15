'use client';

import React, { useMemo, useState } from 'react';
import {
  FiRefreshCw,
  FiExternalLink,
  FiSearch,
  FiAlertTriangle,
  FiInfo,
  FiZap,
  FiActivity,
  FiLayers,
} from 'react-icons/fi';
import { getCryptoDashboardAction } from '@/actions/analysis';
import { CryptoCoinMetrics, CryptoDashboardData } from '@/types/crypto';

type ScannerMode = 'momentum_4h' | 'cross_radar' | 'all';

function InfoTip({ text, align = 'left' }: { text: string; align?: 'left' | 'right' | 'center' }) {
  const [open, setOpen] = useState(false);
  const posCls =
    align === 'right'
      ? 'right-0'
      : align === 'center'
        ? 'left-1/2 -translate-x-1/2'
        : 'left-0';

  return (
    <span
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onBlur={() => setOpen(false)}
        aria-label="Bilgi"
        className="inline-flex items-center justify-center text-base-content/50 hover:text-primary transition-colors cursor-help p-0.5"
      >
        <FiInfo className="w-3.5 h-3.5" />
      </button>
      {open && (
        <span
          className={`absolute bottom-full mb-2 ${posCls} z-50 w-64 sm:w-72 p-2.5 rounded-xl bg-base-100 text-base-content border border-base-content/20 shadow-2xl text-[11px] font-sans font-normal normal-case tracking-normal leading-relaxed text-left pointer-events-none`}
        >
          {text}
        </span>
      )}
    </span>
  );
}

function fmtPct(val: number | null | undefined, digits = 2, showPlus = true): string {
  if (val === null || val === undefined || isNaN(Number(val))) return '—';
  const n = Number(val);
  const sign = showPlus && n > 0 ? '+' : '';
  return `${sign}${n.toFixed(digits)}%`;
}

function fmtPrice(val: number | null | undefined): string {
  if (val === null || val === undefined || isNaN(Number(val))) return '—';
  const p = Number(val);
  if (p >= 1000) return `$${p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (p >= 10) return `$${p.toFixed(2)}`;
  if (p >= 1) return `$${p.toFixed(3)}`;
  if (p >= 0.01) return `$${p.toFixed(4)}`;
  return `$${p.toFixed(6)}`;
}

function fmtMcap(val: number | null | undefined): string {
  if (!val) return '—';
  if (val >= 1e12) return `$${(val / 1e12).toFixed(2)}T`;
  if (val >= 1e9) return `$${(val / 1e9).toFixed(1)}B`;
  return `$${(val / 1e6).toFixed(0)}M`;
}

const LIGHT_MAP = {
  green: {
    border: 'border-emerald-500/35',
    bg: 'bg-emerald-500/[0.06]',
    badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35',
    text: 'text-emerald-400',
  },
  yellow: {
    border: 'border-amber-500/35',
    bg: 'bg-amber-500/[0.06]',
    badge: 'bg-amber-500/15 text-amber-400 border-amber-500/35',
    text: 'text-amber-400',
  },
  red: {
    border: 'border-rose-500/35',
    bg: 'bg-rose-500/[0.06]',
    badge: 'bg-rose-500/15 text-rose-400 border-rose-500/35',
    text: 'text-rose-400',
  },
};

function renderCrossBadge(coin: CryptoCoinMetrics) {
  if (coin.recent_cross === 'GOLDEN_CROSS') {
    return (
      <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 whitespace-nowrap">
        ✨ GOLDEN CROSS{coin.days_since_cross != null ? ` (${coin.days_since_cross}g)` : ''}
      </span>
    );
  }
  if (coin.recent_cross === 'DEATH_CROSS') {
    return (
      <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-rose-500/20 text-rose-300 border border-rose-500/40 whitespace-nowrap">
        💀 DEATH CROSS{coin.days_since_cross != null ? ` (${coin.days_since_cross}g)` : ''}
      </span>
    );
  }
  if (coin.recent_cross === 'APPROACHING_GOLDEN') {
    return (
      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/25 whitespace-nowrap">
        ↗️ GC Yaklaşıyor ({fmtPct(coin.cross_gap_pct, 1)})
      </span>
    );
  }
  if (coin.recent_cross === 'APPROACHING_DEATH') {
    return (
      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 whitespace-nowrap">
        ↘️ DC Yaklaşıyor ({fmtPct(coin.cross_gap_pct, 1)})
      </span>
    );
  }
  if (coin.cross_state === 'GOLDEN') {
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
        SMA50 &gt; 200
      </span>
    );
  }
  if (coin.cross_state === 'DEATH') {
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/10 text-rose-400 border border-rose-500/20">
        SMA50 &lt; 200
      </span>
    );
  }
  return <span className="text-[10px] opacity-40">—</span>;
}

export default function CryptoDashboardTab({
  initialData,
}: {
  initialData: CryptoDashboardData | null;
}) {
  const [data, setData] = useState<CryptoDashboardData | null>(initialData);
  const [refreshing, setRefreshing] = useState(false);
  const [scannerMode, setScannerMode] = useState<ScannerMode>('momentum_4h');
  const [selectedNarrative, setSelectedNarrative] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const fresh = await getCryptoDashboardAction();
      if (fresh) setData(fresh);
    } finally {
      setRefreshing(false);
    }
  };

  const activeRows = useMemo(() => {
    if (!data) return [];
    let list: CryptoCoinMetrics[] = [];
    if (scannerMode === 'momentum_4h') {
      list = data.setups?.momentum_4h || [];
    } else if (scannerMode === 'cross_radar') {
      list = data.setups?.cross_radar || [];
    } else {
      list = data.top_coins || [];
    }

    if (selectedNarrative) {
      list = list.filter((c) => c.category === selectedNarrative);
    }
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (c) =>
          c.base.toLowerCase().includes(q) ||
          c.symbol.toLowerCase().includes(q) ||
          c.category.toLowerCase().includes(q),
      );
    }
    return list;
  }, [data, scannerMode, selectedNarrative, search]);

  if (!data) {
    return (
      <div className="bg-base-200/70 rounded-2xl border border-base-300 p-10 text-center space-y-3">
        <FiAlertTriangle className="w-8 h-8 mx-auto text-warning" />
        <div className="font-bold text-base">Kripto Dashboard Verisi Henüz Yok</div>
        <p className="text-xs opacity-60 max-w-md mx-auto">
          Crypto Scanner job her 30 dakikada bir Binance üzerinden en likit Top 60 coini tarayıp Firestore&apos;a yazar.
        </p>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="btn btn-sm btn-primary gap-2"
        >
          <FiRefreshCw className={refreshing ? 'animate-spin' : ''} />
          <span>Yenile</span>
        </button>
      </div>
    );
  }

  const regime = data.regime;
  const lightStyle = LIGHT_MAP[regime.overall_light] || LIGHT_MAP.yellow;
  const fng = data.macro?.fear_greed;
  const glob = data.macro?.global;
  const majorsList: { key: 'BTC' | 'ETH' | 'SOL'; name: string; role: string }[] = [
    { key: 'BTC', name: 'Bitcoin', role: 'Kripto Endeksi (SPY)' },
    { key: 'ETH', name: 'Ethereum', role: 'Altcoin Lideri' },
    { key: 'SOL', name: 'Solana', role: 'Yüksek Beta Lideri' },
  ];

  const updatedStr = data.generated_at
    ? new Date(data.generated_at).toLocaleTimeString('tr-TR', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

  return (
    <div className="space-y-4">
      {/* 1. CRYPTO REGIME BANNER */}
      <div className={`rounded-2xl border ${lightStyle.border} ${lightStyle.bg} p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3`}>
        <div className="flex items-start sm:items-center gap-3">
          <div className="inline-flex items-center px-2.5 py-1.5 gap-1.5 rounded-full bg-base-300/90 border border-base-content/15 shrink-0">
            <span className={`w-3.5 h-3.5 rounded-full ${regime.overall_light === 'red' ? 'bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,1)] scale-110' : 'bg-rose-950/60 opacity-30'}`} />
            <span className={`w-3.5 h-3.5 rounded-full ${regime.overall_light === 'yellow' ? 'bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,1)] scale-110' : 'bg-amber-950/60 opacity-30'}`} />
            <span className={`w-3.5 h-3.5 rounded-full ${regime.overall_light === 'green' ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,1)] scale-110' : 'bg-emerald-950/60 opacity-30'}`} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-sm sm:text-base font-black tracking-tight ${lightStyle.text}`}>
                {regime.label}
              </span>
              <span className={`text-[11px] font-mono font-extrabold px-2 py-0.5 rounded-lg border ${lightStyle.badge}`}>
                Skor: {regime.composite_score}/100
              </span>
              <InfoTip text="Kripto rejimi: BTC EMA10/20/50/200 (40p) + Top 60 Breadth (30p) + ETH & SOL teyidi (15p) + Fear & Greed ve Funding sağlığı (15p). Kırmızı ışıkta altcoin vurkaç riski çok yüksektir." />
            </div>
            <p className="text-xs opacity-75 mt-0.5">{regime.summary}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end lg:self-center">
          <span className="text-[11px] font-mono opacity-60">
            7/24 • 30dk • Son: {updatedStr}
          </span>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="btn btn-xs btn-ghost border border-base-content/15 gap-1.5"
          >
            <FiRefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin text-primary' : 'text-emerald-400'}`} />
            <span>Yenile</span>
          </button>
        </div>
      </div>

      {/* 2. MACRO STRIP (Fear & Greed, Dominance, Breadth, Funding) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Fear & Greed */}
        <div className="rounded-2xl border border-base-content/10 bg-base-200/60 p-3.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] font-bold opacity-65">
            <span>FEAR &amp; GREED</span>
            <InfoTip text="Kripto Korku & Açgözlülük Endeksi (0-100). 20 altı aşırı korku (dip aramaları), 80 üstü aşırı açgözlülük (tepe/düzeltme riski)." />
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span
              className={`text-2xl font-mono font-black ${
                !fng
                  ? ''
                  : fng.value <= 25
                    ? 'text-rose-400'
                    : fng.value >= 75
                      ? 'text-amber-400'
                      : 'text-emerald-400'
              }`}
            >
              {fng ? fng.value : '—'}
            </span>
            <span className="text-xs font-bold opacity-80 truncate">
              {fng?.classification || '—'}
            </span>
          </div>
          <div className="text-[10px] font-mono opacity-55 mt-1">
            7G Değişim: {fng ? `${fng.delta_7d >= 0 ? '+' : ''}${fng.delta_7d}` : '—'}
          </div>
        </div>

        {/* BTC Dominance & Total MCap */}
        <div className="rounded-2xl border border-base-content/10 bg-base-200/60 p-3.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] font-bold opacity-65">
            <span>BTC DOMINANCE</span>
            <InfoTip text="BTC.D yükselirken para altcoinlerden BTC'ye kaçar. BTC.D düşerken (ve ETH/BTC yükselirken) altcoin rallisi (altseason) başlar." />
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-mono font-black">
              {glob?.btc_dominance != null ? `${glob.btc_dominance.toFixed(1)}%` : '—'}
            </span>
            <span className="text-[11px] font-mono opacity-65">
              ETH: {glob?.eth_dominance != null ? `${glob.eth_dominance.toFixed(1)}%` : '—'}
            </span>
          </div>
          <div className="text-[10px] font-mono opacity-60 mt-1 flex items-center justify-between">
            <span>MCap: {fmtMcap(glob?.total_mcap_usd)}</span>
            {glob?.mcap_change_24h != null && (
              <span className={glob.mcap_change_24h >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                {fmtPct(glob.mcap_change_24h, 1)}
              </span>
            )}
          </div>
        </div>

        {/* Top-60 Breadth */}
        <div className="rounded-2xl border border-base-content/10 bg-base-200/60 p-3.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] font-bold opacity-65">
            <span>TOP {regime.breadth.universe_size} BREADTH</span>
            <InfoTip text="En likit kriptoların yüzde kaçı günlük EMA20 ve SMA50 üzerinde? %60 üstü sağlıklı boğa piyasası, %30 altı zayıf ayı piyasasıdır." />
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span
              className={`text-2xl font-mono font-black ${
                regime.breadth.pct_above_ema20 >= 60
                  ? 'text-emerald-400'
                  : regime.breadth.pct_above_ema20 >= 35
                    ? 'text-amber-400'
                    : 'text-rose-400'
              }`}
            >
              {regime.breadth.pct_above_ema20.toFixed(0)}%
            </span>
            <span className="text-[11px] opacity-65">&gt; EMA20</span>
          </div>
          <div className="text-[10px] font-mono opacity-60 mt-1">
            &gt;SMA50: <strong>{regime.breadth.pct_above_sma50.toFixed(0)}%</strong> • &gt;SMA200:{' '}
            <strong>{regime.breadth.pct_above_sma200.toFixed(0)}%</strong>
          </div>
        </div>

        {/* Avg Funding & ETH/BTC */}
        <div className="rounded-2xl border border-base-content/10 bg-base-200/60 p-3.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] font-bold opacity-65">
            <span>AVG FUNDING / ETH-BTC</span>
            <InfoTip
              align="right"
              text="Binance Vadeli Fonlama Oranı (8 saatlik). +%0.03 üstü piyasada aşırı kaldıraçlı long yığılması (long squeeze riski) demektir; negatif funding ise short sıkışması yakıtıdır."
            />
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span
              className={`text-2xl font-mono font-black ${
                regime.avg_funding_pct >= 0.03
                  ? 'text-rose-400'
                  : regime.avg_funding_pct < 0
                    ? 'text-emerald-400'
                    : 'text-base-content'
              }`}
            >
              {fmtPct(regime.avg_funding_pct, 3)}
            </span>
          </div>
          <div className="text-[10px] font-mono opacity-60 mt-1 flex items-center justify-between">
            <span>ETH/BTC: {regime.eth_btc_ratio ?? '—'}</span>
            <span className="opacity-80">
              {regime.avg_funding_pct >= 0.03
                ? '⚠️ Long Sıkışık'
                : regime.avg_funding_pct < -0.01
                  ? '🔥 Short Yakıtı'
                  : 'Normal'}
            </span>
          </div>
        </div>
      </div>

      {/* 3. BIG 3 CORE CARDS (BTC, ETH, SOL) */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <FiActivity className="w-4 h-4 text-primary" />
          <h3 className="text-sm font-extrabold uppercase tracking-wider">
            Çekirdek Kripto Pusulası (BTC • ETH • SOL)
          </h3>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
          {majorsList.map(({ key, name, role }) => {
            const coin = data.majors?.[key];
            if (!coin) return null;
            const tColor =
              coin.trend_state === 'UPTREND'
                ? 'border-emerald-500/35'
                : coin.trend_state === 'PULLBACK'
                  ? 'border-amber-500/35'
                  : 'border-rose-500/35';
            const tBadge =
              coin.trend_state === 'UPTREND'
                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                : coin.trend_state === 'PULLBACK'
                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                  : 'bg-rose-500/15 text-rose-400 border-rose-500/30';

            const emaRows = [
              { label: 'EMA 10', val: coin.ema10, dist: coin.dist_ema10_pct },
              { label: 'EMA 20', val: coin.ema20, dist: coin.dist_ema20_pct },
              { label: 'EMA 50', val: coin.ema50, dist: coin.dist_ema50_pct },
              { label: 'EMA 200', val: coin.ema200, dist: coin.dist_ema200_pct },
            ];
            const smaRows = [
              { label: 'SMA 50', val: coin.sma50, dist: coin.dist_sma50_pct },
              { label: 'SMA 200', val: coin.sma200, dist: coin.dist_sma200_pct },
            ];

            return (
              <div
                key={key}
                className={`rounded-2xl border ${tColor} bg-base-200/60 p-4 flex flex-col gap-3`}
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-2 border-b border-base-content/10 pb-2.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-black">{key}</span>
                      <span className="text-xs opacity-60 font-medium">{name}</span>
                      <a
                        href={`https://www.tradingview.com/chart/?symbol=BINANCE:${coin.symbol}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="opacity-50 hover:opacity-100 hover:text-primary transition-opacity"
                        title="TradingView'de Aç"
                      >
                        <FiExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                    <div className="text-[11px] opacity-50">{role}</div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded border ${tBadge}`}>
                      {coin.trend_state}
                    </span>
                    {renderCrossBadge(coin)}
                  </div>
                </div>

                {/* Price + 24H / 7D / 30D */}
                <div className="flex items-baseline justify-between">
                  <div className="text-2xl font-mono font-black">{fmtPrice(coin.price)}</div>
                  <div className="text-[11px] font-mono opacity-70">
                    Funding:{' '}
                    <span
                      className={
                        (coin.funding_rate_pct ?? 0) >= 0.03
                          ? 'text-rose-400 font-bold'
                          : (coin.funding_rate_pct ?? 0) < 0
                            ? 'text-emerald-400 font-bold'
                            : ''
                      }
                    >
                      {fmtPct(coin.funding_rate_pct, 3)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px]">
                  {[
                    { lbl: '24s', val: coin.ret_1d },
                    { lbl: '7G', val: coin.ret_7d },
                    { lbl: '30G', val: coin.ret_30d },
                  ].map((r) => (
                    <div
                      key={r.lbl}
                      className={`px-2 py-1 rounded-lg border flex items-center justify-between ${
                        (r.val ?? 0) >= 0
                          ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
                          : 'bg-rose-500/10 border-rose-500/20 text-rose-400'
                      }`}
                    >
                      <span className="opacity-70">{r.lbl}</span>
                      <span className="font-bold">{fmtPct(r.val, 1)}</span>
                    </div>
                  ))}
                </div>

                {/* Split EMA Stack & SMA Benchmarks */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="rounded-xl bg-base-100/50 border border-base-content/10 p-2 space-y-1">
                    <div className="text-[9px] font-extrabold uppercase tracking-wider opacity-50">
                      EMA Stack (1D)
                    </div>
                    {emaRows.map((m) => (
                      <div key={m.label} className="flex items-center justify-between text-[11px] font-mono">
                        <span className="opacity-65">{m.label}</span>
                        <span className={(m.dist ?? 0) >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                          {fmtPct(m.dist, 1)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="rounded-xl bg-base-100/50 border border-base-content/10 p-2 space-y-1 flex flex-col justify-between">
                    <div className="space-y-1">
                      <div className="text-[9px] font-extrabold uppercase tracking-wider opacity-50">
                        SMA Benchmarks
                      </div>
                      {smaRows.map((m) => (
                        <div key={m.label} className="flex items-center justify-between text-[11px] font-mono">
                          <span className="opacity-65">{m.label}</span>
                          <span className={(m.dist ?? 0) >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                            {fmtPct(m.dist, 1)}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="pt-1 border-t border-base-content/10 flex items-center justify-between text-[10px] font-mono opacity-65">
                      <span>ATR14</span>
                      <span className="font-bold">{coin.atr14_pct != null ? `${coin.atr14_pct.toFixed(1)}%` : '—'}</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. CRYPTO NARRATIVE ROTATION */}
      {data.narratives && data.narratives.length > 0 && (
        <div className="rounded-2xl border border-base-content/10 bg-base-200/50 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FiLayers className="w-4 h-4 text-emerald-400" />
              <h3 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider">
                Kripto Anlatı (Kategori) Rotasyonu
              </h3>
              <InfoTip text="Tıpkı hisse sektör rotasyonu gibi: Paranın hangi kripto kategorisine (Layer-1, DeFi, AI, Meme vb.) aktığını gösterir. Tıklayarak aşağıdaki listeyi filtreleyebilirsin." />
            </div>
            {selectedNarrative && (
              <button
                type="button"
                onClick={() => setSelectedNarrative(null)}
                className="btn btn-xs btn-ghost text-xs"
              >
                Filtreyi Temizle ({selectedNarrative}) ✕
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {data.narratives.map((nar) => {
              const isSelected = selectedNarrative === nar.name;
              const stateCls =
                nar.state === 'LEADING'
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-400'
                  : nar.state === 'IMPROVING'
                    ? 'border-sky-500/35 bg-sky-500/10 text-sky-400'
                    : nar.state === 'WEAKENING'
                      ? 'border-amber-500/35 bg-amber-500/10 text-amber-400'
                      : 'border-rose-500/25 bg-rose-500/5 text-rose-400';

              return (
                <button
                  key={nar.name}
                  type="button"
                  onClick={() => {
                    setSelectedNarrative(isSelected ? null : nar.name);
                    if (!isSelected && scannerMode !== 'all') {
                      // keep current mode unless it has 0 items
                    }
                  }}
                  className={`text-left rounded-xl border p-2.5 transition-all cursor-pointer ${
                    isSelected
                      ? 'ring-2 ring-primary border-primary bg-primary/10'
                      : 'border-base-content/10 bg-base-100/60 hover:border-base-content/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-extrabold truncate">{nar.name}</span>
                    <span className="text-[10px] font-mono opacity-55">({nar.count})</span>
                  </div>
                  <div className="flex items-center justify-between mt-1.5 font-mono text-[11px]">
                    <span className={nar.median_7d >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                      7G: {fmtPct(nar.median_7d, 1)}
                    </span>
                    <span className="opacity-70">{nar.pct_above_ema20.toFixed(0)}% &gt;E20</span>
                  </div>
                  <div className="flex items-center justify-between mt-1.5 gap-1">
                    <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded border ${stateCls}`}>
                      {nar.state}
                    </span>
                    <span className="text-[10px] opacity-55 truncate">
                      {nar.leaders.slice(0, 2).join(', ')}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 5. 3-MODE CRYPTO SCANNER */}
      <div className="rounded-2xl border border-base-content/10 bg-base-200/50 p-4 space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Mode Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setScannerMode('momentum_4h')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                scannerMode === 'momentum_4h'
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'bg-base-100/70 hover:bg-base-100 opacity-80'
              }`}
            >
              <FiZap className="w-3.5 h-3.5" />
              <span>Vurkaç / 4H Momentum ({data.counts?.momentum_4h ?? 0})</span>
            </button>

            <button
              type="button"
              onClick={() => setScannerMode('cross_radar')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                scannerMode === 'cross_radar'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-base-100/70 hover:bg-base-100 opacity-80'
              }`}
            >
              <span>✨</span>
              <span>
                Golden / Death Cross ({data.counts?.cross_radar ?? 0})
              </span>
            </button>

            <button
              type="button"
              onClick={() => setScannerMode('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                scannerMode === 'all'
                  ? 'bg-primary text-primary-content shadow-sm'
                  : 'bg-base-100/70 hover:bg-base-100 opacity-80'
              }`}
            >
              <span>📊</span>
              <span>Top {data.counts?.universe ?? 60} Tümü</span>
            </button>
          </div>

          {/* Search */}
          <div className="relative w-full md:w-56">
            <FiSearch className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Coin veya kategori ara..."
              className="input input-xs sm:input-sm input-bordered w-full pl-8 rounded-xl bg-base-100/70"
            />
          </div>
        </div>

        {/* Red-Light Guardrail Banner for Momentum */}
        {regime.overall_light === 'red' && scannerMode === 'momentum_4h' && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300 flex items-center gap-2">
            <FiAlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>
              <strong>Kırmızı Piyasa Uyarısı:</strong> BTC ana ortalamaların altında (Skor {regime.composite_score}/100). Aşağıdaki kurulumlar BTC&apos;ye göre güçlü dursa da kırmızı piyasada sahte kırılım riski yüksektir — işlem açılacaksa çok küçük boyut ve ATR stop şarttır.
            </span>
          </div>
        )}

        {/* Mode Explanation Subtitle */}
        <div className="text-[11px] opacity-65">
          {scannerMode === 'momentum_4h' && (
            <span>
              <strong>Vurkaç Modu (4H + 1D):</strong> Günlük EMA20 üstünde, 4 saatlikte hacim patlaması (RVOL ≥ 1.45x) + BTC&apos;den güçlü (RS+) momentum coinleri. Stop 4H EMA20 / ATR bazlıdır.
            </span>
          )}
          {scannerMode === 'cross_radar' && (
            <span>
              <strong>Golden / Death Cross Radarı:</strong> Son 7 günde SMA50 × SMA200 kesişimi yapanlar veya kesişime %3.5 içinde yaklaşanlar.
            </span>
          )}
          {scannerMode === 'all' && (
            <span>
              <strong>En Likit Top {data.counts?.universe ?? 60} USDT Paritesi:</strong> 24 saatlik hacme göre sıralı canlı tablo (stablecoinler hariç).
            </span>
          )}
        </div>

        {/* Results Table */}
        {activeRows.length === 0 ? (
          <div className="rounded-xl border border-base-content/10 bg-base-100/40 p-8 text-center text-xs opacity-65">
            Bu filtrede şu an kriterlere uyan kripto yok.{' '}
            {selectedNarrative && (
              <button
                type="button"
                onClick={() => setSelectedNarrative(null)}
                className="link link-primary ml-1"
              >
                Kategori filtresini kaldır
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-base-content/10 bg-base-100/40">
            <table className="table table-xs sm:table-sm w-full">
              <thead>
                <tr className="text-[10px] uppercase tracking-wider opacity-60 border-b border-base-content/10">
                  <th>Coin</th>
                  {scannerMode === 'momentum_4h' && (
                    <th>Skor / Sinyal</th>
                  )}
                  {(scannerMode === 'cross_radar' || scannerMode === 'all') && (
                    <th>Cross / Trend</th>
                  )}
                  <th className="text-right">Fiyat</th>
                  <th className="text-right">24s</th>
                  <th className="text-right">7G</th>
                  <th className="text-right">RS vs BTC</th>
                  <th className="text-right">RVOL (4H/1D)</th>
                  <th className="text-right">Funding</th>
                  {scannerMode === 'momentum_4h' && (
                    <th className="text-right">ATR Stop</th>
                  )}
                  <th className="text-right">Grafik</th>
                </tr>
              </thead>
              <tbody>
                {activeRows.map((c) => {
                  const gradeCls =
                    c.grade === 'A+'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : c.grade === 'A'
                        ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                        : 'bg-base-300 text-base-content/80 border-base-content/15';

                  return (
                    <tr
                      key={`${scannerMode}-${c.symbol}`}
                      className="hover:bg-base-200/60 border-b border-base-content/5"
                    >
                      {/* Coin */}
                      <td>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono opacity-45 w-5">#{c.vol_rank}</span>
                          <div>
                            <div className="font-black text-xs sm:text-sm flex items-center gap-1.5">
                              <span>{c.base}</span>
                              <span className="text-[9px] font-semibold px-1.5 py-0.2 rounded bg-base-200 opacity-75">
                                {c.category}
                              </span>
                            </div>
                            {c.signal_note && (
                              <div className="text-[10px] opacity-55">{c.signal_note}</div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Score / Signal */}
                      {scannerMode === 'momentum_4h' && (
                        <td>
                          <div className="flex items-center gap-1.5">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-black border ${gradeCls}`}>
                              {c.grade} {c.score}
                            </span>
                            {c.recent_cross && renderCrossBadge(c)}
                          </div>
                        </td>
                      )}

                      {/* Cross / Trend */}
                      {(scannerMode === 'cross_radar' || scannerMode === 'all') && (
                        <td>
                          <div className="flex flex-wrap items-center gap-1">
                            {renderCrossBadge(c)}
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                c.trend_state === 'UPTREND'
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : c.trend_state === 'PULLBACK'
                                    ? 'bg-amber-500/15 text-amber-400'
                                    : 'bg-rose-500/10 text-rose-400'
                              }`}
                            >
                              {c.trend_state}
                            </span>
                          </div>
                        </td>
                      )}

                      {/* Price */}
                      <td className="text-right font-mono font-bold text-xs">
                        {fmtPrice(c.price)}
                      </td>

                      {/* 24h */}
                      <td
                        className={`text-right font-mono font-bold text-xs ${
                          (c.ret_1d ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {fmtPct(c.ret_1d, 1)}
                      </td>

                      {/* 7D */}
                      <td
                        className={`text-right font-mono font-bold text-xs ${
                          (c.ret_7d ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {fmtPct(c.ret_7d, 1)}
                      </td>

                      {/* RS vs BTC */}
                      <td
                        className={`text-right font-mono font-bold text-xs ${
                          (c.rs_vs_btc_7d ?? 0) > 0 ? 'text-emerald-400' : 'text-rose-400/80'
                        }`}
                      >
                        {fmtPct(c.rs_vs_btc_7d, 1)}
                      </td>

                      {/* RVOL */}
                      <td className="text-right font-mono text-xs">
                        <span
                          className={
                            (c.rvol_4h ?? 0) >= 1.8
                              ? 'text-amber-300 font-black'
                              : 'opacity-80'
                          }
                        >
                          {c.rvol_4h != null ? `${c.rvol_4h.toFixed(1)}x` : '—'}
                        </span>
                        <span className="opacity-40 mx-0.5">/</span>
                        <span
                          className={
                            (c.rvol_1d ?? 0) >= 1.8
                              ? 'text-amber-300 font-bold'
                              : 'opacity-65'
                          }
                        >
                          {c.rvol_1d != null ? `${c.rvol_1d.toFixed(1)}x` : '—'}
                        </span>
                      </td>

                      {/* Funding */}
                      <td className="text-right font-mono text-[11px]">
                        {c.funding_rate_pct != null ? (
                          <span
                            className={
                              c.funding_warning === 'EXTREME_LONG_CROWDING' ||
                              c.funding_warning === 'HIGH_FUNDING'
                                ? 'text-rose-400 font-bold'
                                : c.funding_warning === 'SHORT_SQUEEZE_FUEL'
                                  ? 'text-emerald-400 font-bold'
                                  : 'opacity-70'
                            }
                            title={c.funding_warning || 'Normal funding'}
                          >
                            {c.funding_warning === 'EXTREME_LONG_CROWDING' && '⚠️ '}
                            {c.funding_warning === 'SHORT_SQUEEZE_FUEL' && '🔥 '}
                            {fmtPct(c.funding_rate_pct, 3)}
                          </span>
                        ) : (
                          <span className="opacity-35">—</span>
                        )}
                      </td>

                      {/* Suggested Stop */}
                      {scannerMode === 'momentum_4h' && (
                        <td className="text-right font-mono text-xs">
                          {c.suggested_stop != null ? (
                            <div>
                              <div className="font-bold text-rose-300">
                                {fmtPrice(c.suggested_stop)}
                              </div>
                              <div className="text-[10px] opacity-60">
                                {fmtPct(c.stop_pct, 1, false)}
                              </div>
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                      )}

                      {/* TradingView Link */}
                      <td className="text-right">
                        <a
                          href={`https://www.tradingview.com/chart/?symbol=BINANCE:${c.symbol}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-xs btn-ghost gap-1 text-[11px]"
                        >
                          <span>TV</span>
                          <FiExternalLink className="w-3 h-3" />
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
