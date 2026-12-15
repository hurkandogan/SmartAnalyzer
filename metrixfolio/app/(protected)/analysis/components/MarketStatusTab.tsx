'use client';

import React, { useState } from 'react';
import {
  FiRefreshCw,
  FiTrendingUp,
  FiActivity,
  FiShield,
  FiAlertTriangle,
  FiZap,
  FiLayers,
  FiInfo,
} from 'react-icons/fi';
import { getMarketStatusAction } from '@/actions/analysis';
import CryptoDashboardTab from './CryptoDashboardTab';

const SENSOR_TR_TIPS: Record<string, string> = {
  distribution_days:
    'Son 25 iş gününde endeksin düne göre daha yüksek hacimle -%0.2 ve altı eksi kapattığı gün sayısı. Büyük fonların gizlice mal boşalttığını gösterir; 5 ve üstü kırmızı alarmdır.',
  defensive_rotation:
    'XLY (lüks tüketim: Amazon, Tesla) / XLP (zorunlu gıda: Walmart, Coca-Cola) oranı ve HYG (riskli tahvil). Büyük para düşüşten 1–2 hafta önce lüksten çıkıp gıda ve güvenli tahvile kaçar.',
  breadth_divergence:
    'Veritabanımızdaki 1.600+ hissenin kaçı son 20 günün en yükseğinde (NH) ve en dibinde (NL)? Endeks zirvedeyken dipler zirveleri geçerse ralli içi boş demektir.',
  leader_breakdown:
    'Kömür madenindeki kanarya mantığı: Büyük düşüşten önce ilk olarak Qullamaggie listesindeki en güçlü lider hisseler EMA20/SMA50 altına kırılır. Düşük % = liderler sağlam.',
  fear_structure:
    'CBOE SKEW > 145 kurumsalların ani çöküşe karşı uzak Put topladığını, VIX9D/VIX > 1.0 ise önümüzdeki 9 gün için yakın tarihli panik başladığını gösterir.',
};

function InfoTip({
  text,
  align = 'left',
}: {
  text: string;
  align?: 'left' | 'right' | 'center';
}) {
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
        className="inline-flex items-center justify-center text-base-content/50 hover:text-primary focus:text-primary transition-colors cursor-help p-0.5"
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

const LIGHT_STYLES: Record<string, {
  dot: string;
  badge: string;
  border: string;
  bg: string;
  text: string;
  label: string;
}> = {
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

function fmtPct(val: any, showPlus = true, digits = 2): string {
  if (val === null || val === undefined || isNaN(Number(val))) return '—';
  const n = Number(val);
  const sign = showPlus && n > 0 ? '+' : '';
  return `${sign}${n.toFixed(digits)}%`;
}

function TrafficLightHousing({ activeLight = 'yellow', size = 'md' }: { activeLight?: string; size?: 'sm' | 'md' | 'lg' }) {
  const lampSize = size === 'lg' ? 'w-5 h-5' : 'w-3.5 h-3.5';
  const pad = size === 'lg' ? 'px-3 py-2 gap-2.5' : 'px-2 py-1 gap-1.5';
  return (
    <div className={`inline-flex items-center ${pad} rounded-full bg-base-300/90 border border-base-content/15 shadow-inner`}>
      <span
        className={`rounded-full ${lampSize} transition-all ${
          activeLight === 'red'
            ? 'bg-rose-500 shadow-[0_0_14px_rgba(244,63,94,1)] scale-110'
            : 'bg-rose-950/60 border border-rose-500/20 opacity-30'
        }`}
        title="Red Light: Defensive / Cash"
      />
      <span
        className={`rounded-full ${lampSize} transition-all ${
          activeLight === 'yellow'
            ? 'bg-amber-400 shadow-[0_0_14px_rgba(251,191,36,1)] scale-110'
            : 'bg-amber-950/60 border border-amber-500/20 opacity-30'
        }`}
        title="Yellow Light: Selective / Half Size"
      />
      <span
        className={`rounded-full ${lampSize} transition-all ${
          activeLight === 'green'
            ? 'bg-emerald-400 shadow-[0_0_14px_rgba(52,211,153,1)] scale-110'
            : 'bg-emerald-950/60 border border-emerald-500/20 opacity-30'
        }`}
        title="Green Light: Bull Surf / Full Size"
      />
    </div>
  );
}

function MaLightPill({
  label,
  value,
  distPct,
  isAbove,
}: {
  label: string;
  value: any;
  distPct: any;
  isAbove: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs ${
        isAbove
          ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
          : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
      }`}
    >
      <div className="flex items-center gap-1.5">
        <span
          className={`w-2 h-2 rounded-full ${
            isAbove
              ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]'
              : 'bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.8)]'
          }`}
        />
        <span className="font-bold tracking-wide">{label}</span>
      </div>
      <div className="font-mono flex items-center gap-1.5">
        <span className="opacity-90">${value != null ? Number(value).toFixed(2) : '—'}</span>
        <span className={`text-[11px] font-bold ${isAbove ? 'text-emerald-400' : 'text-rose-400'}`}>
          ({fmtPct(distPct, true, 1)})
        </span>
      </div>
    </div>
  );
}

export interface SectorFilterSelection {
  label: string;
  keywords: string[];
}

const ETF_SECTOR_KEYWORDS: Record<string, string[]> = {
  XLK: ['software', 'computer', 'semiconductor', 'electronic', 'office/business'],
  SMH: ['semiconductor'],
  XLC: ['internet', 'media', 'telecommunication'],
  XLY: ['retail', 'auto', 'entertainment', 'leisure', 'home builder', 'lodging', 'apparel', 'toys'],
  XLF: ['bank', 'finan', 'insurance', 'savings', 'private equity', 'investment'],
  XLI: ['aerospace', 'machinery', 'engineering', 'transport', 'commercial services', 'airline', 'building', 'electrical', 'hand/machine', 'environmental'],
  XLV: ['healthcare', 'pharma', 'biotech'],
  XBI: ['biotech'],
  XLE: ['oil', 'gas', 'energy', 'pipeline', 'coal'],
  XLP: ['food', 'beverage', 'cosmetic', 'household', 'agriculture'],
  XLU: ['electric', 'water', 'gas'],
  XLB: ['mining', 'chemical', 'iron', 'steel', 'metal', 'forest', 'packaging'],
  XLRE: ['reit', 'real estate'],
};

interface MarketStatusTabProps {
  initialStatus: any;
  initialCrypto?: any;
  assets?: any[];
  subTab: 'overview' | 'sectors' | 'internals' | 'crypto';
  onSubTabChange: (t: 'overview' | 'sectors' | 'internals' | 'crypto') => void;
  onNavigateTab?: (tab: 'active' | 'early_surf') => void;
  onSelectSector?: (selection: SectorFilterSelection) => void;
}

export default function MarketStatusTab({
  initialStatus,
  initialCrypto = null,
  assets = [],
  subTab,
  onSubTabChange,
  onNavigateTab,
  onSelectSector,
}: MarketStatusTabProps) {
  const [statusData, setStatusData] = useState<any>(initialStatus);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const fresh = await getMarketStatusAction();
      if (fresh) setStatusData(fresh);
    } finally {
      setRefreshing(false);
    }
  };

  if (!statusData) {
    return (
      <div className="bg-base-200/70 rounded-2xl border border-base-300 p-10 text-center space-y-3">
        <FiAlertTriangle className="w-8 h-8 mx-auto text-warning" />
        <div className="font-bold text-base">Market Status Data Not Yet Available</div>
        <p className="text-xs opacity-60 max-w-md mx-auto">
          The Market Pulse job syncs live index moving averages, 1,600+ stock breadth, and options volatility to Firebase every 30 minutes.
        </p>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="btn btn-sm btn-primary gap-2"
        >
          <FiRefreshCw className={refreshing ? 'animate-spin' : ''} />
          <span>Reload Status</span>
        </button>
      </div>
    );
  }

  const {
    regime = {},
    indices = {},
    sector_etfs = [],
    rotation = {},
    breadth = {},
    options_macro = {},
    options_pricing = {},
    top_detector = {},
    setups = {},
  } = statusData;

  const overallLight = regime.overall_light || 'yellow';
  const style = LIGHT_STYLES[overallLight] || LIGHT_STYLES.yellow;
  const pillars = regime.pillars || {};
  const actionPlan = regime.action_plan || {};

  const indexOrder = ['QQQ', 'SPY', 'RSP', 'IWM'];
  const history14d: any[] = breadth.history_14d || [];
  // Sort internal sectors strictly Best -> Worst (pct_above_ema20 DESC, then delta_5d_ema20_pct DESC, then bull_surf_pct DESC)
  const sectors: any[] = [...(breadth.sector_breadth || [])].sort((a, b) => {
    const e20Diff = (Number(b.pct_above_ema20) || 0) - (Number(a.pct_above_ema20) || 0);
    if (e20Diff !== 0) return e20Diff;
    const d5Diff = (Number(b.delta_5d_ema20_pct) || 0) - (Number(a.delta_5d_ema20_pct) || 0);
    if (d5Diff !== 0) return d5Diff;
    return (Number(b.bull_surf_pct) || 0) - (Number(a.bull_surf_pct) || 0);
  });
  const sectorEtfs: any[] = Array.isArray(sector_etfs) ? sector_etfs : [];
  const topSectors = sectors.slice(0, 5);
  const bottomSectors = [...sectors].reverse().slice(0, 5);
  const heatingSectors = [...sectors]
    .sort((a, b) => (Number(b.delta_5d_ema20_pct) || 0) - (Number(a.delta_5d_ema20_pct) || 0))
    .slice(0, 4);
  const coolingSectors = [...sectors]
    .sort((a, b) => (Number(a.delta_5d_ema20_pct) || 0) - (Number(b.delta_5d_ema20_pct) || 0))
    .slice(0, 4);

  // Helper to count how many active setups in `assets` match a given list of sector keywords
  const countMatchingSetups = (keywords: string[]) => {
    if (!assets.length || !keywords.length) return 0;
    const kws = keywords.map((k) => k.toLowerCase());
    let cnt = 0;
    for (const a of assets) {
      const q = a?.analysis?.qullamaggie;
      const es = a?.analysis?.early_surf;
      const ep = a?.analysis?.episodic_pivot;
      const hasAny =
        (q && Number(q.score) > 0 && (q.status === 'candidate' || q.status === 'watch')) ||
        (es && Number(es.score) > 0 && (es.status === 'candidate' || es.status === 'watch')) ||
        (ep && Number(ep.score) > 0 && (ep.status === 'candidate' || ep.status === 'watch'));
      if (!hasAny) continue;
      const sec = String(
        q?.sector || es?.sector || ep?.sector || a?.analysis?.sector || ''
      ).toLowerCase();
      if (sec && kws.some((kw) => sec.includes(kw))) cnt++;
    }
    return cnt;
  };

  const vix = options_macro.vix || {};
  const term = options_macro.term_structure || {};
  const credit = options_macro.credit_hyg || {};
  const rates = options_macro.rates_and_fx || {};

  return (
    <div className="space-y-5">
      {/* 1. COMPACT MASTER REGIME BAR + 3 SUB-TABS */}
      <div className={`rounded-2xl border ${style.border} ${style.bg} p-4 shadow-sm space-y-3`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3.5">
            <TrafficLightHousing activeLight={overallLight} size="md" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold border tracking-wider ${style.badge}`}>
                  {regime.regime_title || style.label}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-base-300/80 border border-base-content/10 text-xs font-mono">
                  Health: <strong className={style.text}>{regime.composite_score ?? '—'}/100</strong>
                </span>
                {top_detector?.score !== undefined && (
                  <span className="px-2 py-0.5 rounded-lg bg-base-300/80 border border-base-content/10 text-xs font-mono">
                    🚨 Top Risk:{' '}
                    <strong
                      className={
                        top_detector.score >= 80
                          ? 'text-rose-400'
                          : top_detector.score >= 60
                            ? 'text-orange-400'
                            : top_detector.score >= 35
                              ? 'text-amber-300'
                              : 'text-emerald-400'
                      }
                    >
                      {top_detector.score}/100
                    </strong>
                  </span>
                )}
                {options_pricing?.put_status && (
                  <span className="px-2 py-0.5 rounded-lg bg-base-300/80 border border-base-content/10 text-xs font-mono">
                    🎯 PUT: <strong>{options_pricing.put_status}</strong> • CALL: <strong>{options_pricing.call_status}</strong>
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-lg bg-base-300/80 border border-base-content/10 text-xs font-mono">
                  📊 &gt;EMA20: <strong>{breadth.pct_above_ema20 ?? '—'}%</strong>
                </span>
              </div>
              <p className="text-xs opacity-80 mt-1 max-w-4xl">
                {regime.headline} • <strong className={style.text}>{actionPlan.max_positions}</strong> ({actionPlan.risk_per_trade})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start lg:self-center shrink-0">
            <span className="text-[11px] opacity-50 font-mono hidden sm:inline">
              {statusData.latest_candle_date || '—'}
            </span>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="btn btn-xs bg-base-200 hover:bg-base-300 border border-base-content/15 gap-1.5"
            >
              <FiRefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin text-primary' : 'text-emerald-400'}`} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* 3 Clean Sub-Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-base-content/10">
          <button
            type="button"
            onClick={() => onSubTabChange('overview')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              subTab === 'overview'
                ? 'bg-primary text-primary-content shadow-sm'
                : 'bg-base-200/70 hover:bg-base-200 opacity-80 hover:opacity-100'
            }`}
          >
            <span>🧭</span>
            <span>Endeksler &amp; Tepe Riski</span>
          </button>

          <button
            type="button"
            onClick={() => onSubTabChange('sectors')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              subTab === 'sectors'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-base-200/70 hover:bg-base-200 opacity-80 hover:opacity-100'
            }`}
          >
            <span>🔥</span>
            <span>Sektör Rotasyonu ({sectorEtfs.length} ETF • {sectors.length} Sektör)</span>
          </button>

          <button
            type="button"
            onClick={() => onSubTabChange('crypto')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              subTab === 'crypto'
                ? 'bg-amber-500 text-slate-950 shadow-sm'
                : 'bg-base-200/70 hover:bg-base-200 opacity-80 hover:opacity-100'
            }`}
          >
            <span>🪙</span>
            <span>Kripto (Top {initialCrypto?.counts?.universe ?? 60})</span>
          </button>

          <button
            type="button"
            onClick={() => onSubTabChange('internals')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              subTab === 'internals'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-base-200/70 hover:bg-base-200 opacity-80 hover:opacity-100'
            }`}
          >
            <span>⚙️</span>
            <span>Breadth &amp; Makro Detay</span>
          </button>
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════
          SUB-TAB 1: ENDEKSLER, TEPE DEDEKTÖRÜ & OPSİYON SKEW
         ════════════════════════════════════════════════════════════════ */}
      {subTab === 'overview' && (
        <div className="space-y-4">
      {/* 2. LIVE BENCHMARK INDICES (QQQ, SPY, RSP, IWM) + EQUAL-WEIGHT ROTATION */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FiActivity className="w-4 h-4 text-primary" />
            <h3 className="text-sm font-extrabold uppercase tracking-wider">
              Live Index Compass &amp; Moving Average Stack (QQQ • SPY • RSP • IWM)
            </h3>
          </div>
          <span className="text-xs opacity-55">
            Updated every 30m • Green = Surfing above EMA10, EMA20 &amp; SMA50
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {indexOrder.map((sym) => {
            const idx = indices[sym];
            if (!idx) return null;
            const lStyle = LIGHT_STYLES[idx.light] || LIGHT_STYLES.yellow;
            const chg1d = Number(idx.change_1d_pct || 0);
            const chg5d = Number(idx.change_5d_pct || 0);

            return (
              <div
                key={sym}
                className={`rounded-2xl border ${lStyle.border} bg-base-200/60 p-4 flex flex-col justify-between gap-3`}
              >
                <div className="flex items-start justify-between gap-2 border-b border-base-content/10 pb-2.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-black tracking-tight">{sym}</span>
                      <span className="text-xs opacity-60 font-medium">{idx.short_name}</span>
                    </div>
                    <div className="text-[11px] opacity-50">{idx.role}</div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <TrafficLightHousing activeLight={idx.light} size="sm" />
                    <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded border ${lStyle.badge}`}>
                      {idx.short_status}
                    </span>
                  </div>
                </div>

                {/* Price & 1D / 5D Change (Two Rows) */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-baseline justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] uppercase tracking-wider opacity-40 font-bold">Last Price</span>
                      {idx.session_tag && idx.session_tag !== 'REG' && (
                        <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          {idx.session_tag === 'PRE' ? 'PRE-MKT' : 'AFTER-HRS'}
                        </span>
                      )}
                    </div>
                    <div className="text-2xl font-mono font-black">
                      ${idx.price != null ? Number(idx.price).toFixed(2) : '—'}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                    <div
                      className={`px-2.5 py-1 rounded-lg font-bold flex items-center justify-between whitespace-nowrap border ${
                        chg1d >= 0
                          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25'
                          : 'bg-rose-500/15 text-rose-400 border-rose-500/25'
                      }`}
                    >
                      <span className="opacity-70 text-[10px]">
                        {idx.session_tag === 'PRE' ? '1D (Pre)' : idx.session_tag === 'POST' ? '1D (Post)' : '1D'}
                      </span>
                      <span>{fmtPct(chg1d)}</span>
                    </div>
                    <div
                      className={`px-2.5 py-1 rounded-lg font-bold flex items-center justify-between whitespace-nowrap border ${
                        chg5d >= 0
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                      }`}
                    >
                      <span className="opacity-70 text-[10px]">5D</span>
                      <span>{fmtPct(chg5d)}</span>
                    </div>
                  </div>
                </div>

                {/* Moving Average Traffic Lights — Split into EMA Stack & SMA Benchmarks */}
                <div className="space-y-2.5">
                  <div className="flex flex-col gap-1">
                    <div className="text-[10px] uppercase tracking-wider font-extrabold opacity-45 px-0.5">
                      EMA Stack
                    </div>
                    <MaLightPill label="EMA 10" value={idx.ema10} distPct={idx.dist_ema10_pct} isAbove={idx.above_ema10} />
                    <MaLightPill label="EMA 20" value={idx.ema20} distPct={idx.dist_ema20_pct} isAbove={idx.above_ema20} />
                    <MaLightPill label="EMA 50" value={idx.ema50} distPct={idx.dist_ema50_pct} isAbove={idx.above_ema50} />
                    <MaLightPill label="EMA 200" value={idx.ema200} distPct={idx.dist_ema200_pct} isAbove={idx.above_ema200} />
                  </div>

                  <div className="flex flex-col gap-1 pt-2 border-t border-base-content/10">
                    <div className="text-[10px] uppercase tracking-wider font-extrabold opacity-45 px-0.5">
                      SMA Benchmarks
                    </div>
                    <MaLightPill label="SMA 50" value={idx.sma50} distPct={idx.dist_sma50_pct} isAbove={idx.above_sma50} />
                    <MaLightPill label="SMA 200" value={idx.sma200} distPct={idx.dist_sma200_pct} isAbove={idx.above_sma200} />
                  </div>
                </div>

                {/* Surf Structure Footer */}
                <div className="flex items-center justify-between pt-2 border-t border-base-content/10 text-[11px]">
                  <span className="opacity-60">EMA10 vs EMA20:</span>
                  <span className={`font-bold ${idx.ema10_gt_ema20 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {idx.ema10_gt_ema20 ? '🟢 EMA10 > EMA20 (Surf)' : '🔴 EMA10 < EMA20 (Inverted)'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Equal-Weight (RSP) vs Cap-Weight (SPY/QQQ) Rotation Callout */}
        {rotation?.title && (
          <div
            className={`rounded-xl border px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
              LIGHT_STYLES[rotation.light]?.border || 'border-base-300'
            } bg-base-200/60`}
          >
            <div className="flex items-start md:items-center gap-3">
              <span className={`w-3 h-3 rounded-full shrink-0 mt-1 md:mt-0 ${LIGHT_STYLES[rotation.light]?.dot}`} />
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wide flex items-center gap-1 flex-wrap">
                  <span>Equal-Weight Breadth Rotation (RSP vs SPY &amp; QQQ):</span>
                  <InfoTip text="RSP tüm S&P 500 hisselerine eşit ağırlık verir; SPY ise sadece Apple/Nvidia gibi devlere bakar. RSP düşerken SPY çıkıyorsa ralli sadece 5–10 dev şirketin sırtında demektir." />
                  <span className={LIGHT_STYLES[rotation.light]?.text}>{rotation.title}</span>
                </div>
                <p className="text-xs opacity-70 mt-0.5">{rotation.description}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 font-mono text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-base-300 border border-base-content/10">
                RSP vs SPY (5D):{' '}
                <strong className={rotation.rsp_vs_spy_5d_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                  {fmtPct(rotation.rsp_vs_spy_5d_pct)}
                </strong>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-base-300 border border-base-content/10">
                RSP vs QQQ (5D):{' '}
                <strong className={rotation.rsp_vs_qqq_5d_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                  {fmtPct(rotation.rsp_vs_qqq_5d_pct)}
                </strong>
              </span>
            </div>
          </div>
        )}
      </div>

      {/* 2B. EARLY WARNING MARKET TOP DETECTOR & OPTIONS PRICING / SKEW RADAR */}
      {(top_detector?.score !== undefined || options_pricing?.verdict_badge) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* LEFT CARD: MARKET TOP DETECTOR (0-100) */}
          {top_detector?.score !== undefined && (() => {
            const score = Number(top_detector.score) || 0;
            const tLight = top_detector.light || (score >= 80 ? 'red' : score >= 60 ? 'orange' : score >= 35 ? 'yellow' : 'green');
            const badgeCls =
              tLight === 'red'
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                : tLight === 'orange'
                  ? 'bg-orange-500/20 text-orange-300 border-orange-500/40'
                  : tLight === 'yellow'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
            const barCls =
              tLight === 'red'
                ? 'bg-rose-500'
                : tLight === 'orange'
                  ? 'bg-orange-500'
                  : tLight === 'yellow'
                    ? 'bg-amber-400'
                    : 'bg-emerald-500';
            const borderCls =
              tLight === 'red'
                ? 'border-rose-500/35'
                : tLight === 'orange'
                  ? 'border-orange-500/35'
                  : tLight === 'yellow'
                    ? 'border-amber-500/30'
                    : 'border-emerald-500/25';

            return (
              <div className={`bg-base-200/60 border ${borderCls} rounded-2xl p-4 space-y-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base-content/10 pb-2.5">
                  <div>
                    <h3 className="text-sm font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                      <span>🚨</span>
                      <span>Market Top Detector (Early Warning)</span>
                      <InfoTip text="Borsa daha düşmeden, büyük fonların gizlice mal boşaltmaya başladığını 5 öncü sensörle yakalar (0–100 tehlike puanı). 60+ dikkat ve kâr kilitle, 80+ nakit ve hedge zamanı." />
                    </h3>
                    <p className="text-[11px] opacity-60">
                      5 leading institutional sensors to spot distribution before indices break
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border tracking-wider ${badgeCls}`}>
                      {top_detector.regime_label}
                    </span>
                    <span className="font-mono text-sm font-black px-2 py-0.5 rounded-lg bg-base-300 border border-base-content/10">
                      {score}/100
                    </span>
                  </div>
                </div>

                {/* Risk Gauge Bar */}
                <div className="space-y-1">
                  <div className="w-full h-2 rounded-full bg-base-300 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${barCls}`}
                      style={{ width: `${Math.min(100, Math.max(4, score))}%` }}
                    />
                  </div>
                  <p className="text-xs opacity-80 leading-relaxed">{top_detector.action_summary}</p>
                </div>

                {/* 5 Leading Sensors List */}
                <div className="space-y-1.5">
                  {(top_detector.sensors || []).map((s: any) => {
                    const dotCls =
                      s.light === 'red'
                        ? 'bg-rose-500'
                        : s.light === 'yellow'
                          ? 'bg-amber-400'
                          : 'bg-emerald-500';
                    const ptsCls =
                      s.light === 'red'
                        ? 'text-rose-400'
                        : s.light === 'yellow'
                          ? 'text-amber-300'
                          : 'text-emerald-400';
                    return (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 bg-base-300/60 border border-base-content/5 rounded-lg px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${dotCls}`} />
                          <span className="font-semibold truncate">{s.label}</span>
                          <InfoTip text={SENSOR_TR_TIPS[s.id] || s.detail} />
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0 font-mono text-[11px]">
                          <span className="opacity-80">{s.value}</span>
                          <span className={`font-bold ${ptsCls}`}>
                            +{s.points}/{s.max_points}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* RIGHT CARD: OPTIONS PRICING & PUT/CALL SKEW RADAR */}
          {options_pricing?.verdict_badge && (() => {
            const vColor = options_pricing.verdict_color || 'yellow';
            const vBadgeCls =
              vColor === 'green'
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : vColor === 'blue'
                  ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                  : vColor === 'orange'
                    ? 'bg-orange-500/20 text-orange-300 border-orange-500/40'
                    : 'bg-amber-500/20 text-amber-300 border-amber-500/40';

            const statusPill = (st: string) => {
              if (st === 'CHEAP') return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
              if (st === 'EXPENSIVE') return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
              return 'bg-amber-500/15 text-amber-300 border-amber-500/35';
            };

            return (
              <div className="bg-base-200/60 border border-base-300 rounded-2xl p-4 space-y-3 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base-content/10 pb-2.5">
                    <div>
                      <h3 className="text-sm font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                        <span>🎯</span>
                        <span>Options Pricing &amp; Put/Call Skew Radar</span>
                        <InfoTip text="Opsiyon alacağın zaman Put mu ucuz, Call mu ucuz yoksa kazıklanıyor musun onu gösterir. PUT: CHEAP ise düz Put alınabilir; PUT: EXPENSIVE ise çıplak Put yerine Bear Put Spread yap!" />
                      </h3>
                      <p className="text-[11px] opacity-60">
                        Live QQQ {options_pricing.qqq_dte ? `${options_pricing.qqq_dte} DTE (${options_pricing.qqq_exp})` : '30–45 DTE'} chain • Are Puts or Calls cheap?
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold ${statusPill(options_pricing.put_status)}`}>
                        PUT: {options_pricing.put_status}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold ${statusPill(options_pricing.call_status)}`}>
                        CALL: {options_pricing.call_status}
                      </span>
                    </div>
                  </div>

                  {/* Verdict Callout */}
                  <div className={`rounded-xl border px-3 py-2 ${vBadgeCls}`}>
                    <div className="text-xs font-extrabold tracking-wide">{options_pricing.verdict_badge}</div>
                    <p className="text-[11px] opacity-90 mt-0.5 leading-relaxed">{options_pricing.verdict_text}</p>
                  </div>

                  {/* 4 Key Options Pricing Metrics */}
                  <div className="grid grid-cols-2 gap-2.5 text-xs font-mono">
                    <div className="bg-base-300/60 border border-base-content/5 rounded-xl p-2.5">
                      <div className="text-[10px] uppercase opacity-75 flex items-center gap-1">
                        <span>VIX IV Rank (1Y)</span>
                        <InfoTip text="VIX son 1 yılda gördüğü en düşük ve en yüksek seviyenin kaçıncı basamağında? <%25 = opsiyonlar ucuz (alım zamanı), >%60 = opsiyonlar pahalı (prim sat veya spread kur)." />
                      </div>
                      <div className="text-base font-black mt-0.5">
                        {options_pricing.vix_ivr_1y !== null && options_pricing.vix_ivr_1y !== undefined
                          ? `${options_pricing.vix_ivr_1y}%`
                          : '—'}
                      </div>
                      <div className="text-[10px] opacity-60">
                        IVP: {options_pricing.vix_ivp_1y ?? '—'}% • 1Y: {options_pricing.vix_low_1y ?? '—'}–{options_pricing.vix_high_1y ?? '—'}
                      </div>
                    </div>

                    <div className="bg-base-300/60 border border-base-content/5 rounded-xl p-2.5">
                      <div className="text-[10px] uppercase opacity-75 flex items-center gap-1">
                        <span>5% OTM Put/Call Skew</span>
                        <InfoTip align="right" text="36 gün sonrası için QQQ'nun %5 aşağısındaki Put ile %5 yukarısındaki Call'ın fiyat şişkinliğini (IV) kıyaslar. 1.25x üstü = Put'lar pahalı şişmiş, Call'lar görece ucuz." />
                      </div>
                      <div className="text-base font-black mt-0.5">
                        {options_pricing.put_call_skew_ratio !== null && options_pricing.put_call_skew_ratio !== undefined
                          ? `${options_pricing.put_call_skew_ratio}x`
                          : '—'}
                      </div>
                      <div className="text-[10px] opacity-60">
                        Put IV {options_pricing.qqq_otm_put_iv_pct ?? '—'}% vs Call {options_pricing.qqq_otm_call_iv_pct ?? '—'}%
                      </div>
                    </div>

                    <div className="bg-base-300/60 border border-base-content/5 rounded-xl p-2.5">
                      <div className="text-[10px] uppercase opacity-75 flex items-center gap-1">
                        <span>CBOE SKEW Index</span>
                        <InfoTip text="S&P 500'de büyük fonların çöküş sigortası (uzak OTM Put) talebini ölçer. Normali 115–135; 145 üstü kurumsalların ani sert düşüşe karşı sigorta topladığını gösterir." />
                      </div>
                      <div
                        className={`text-base font-black mt-0.5 ${
                          (options_pricing.cboe_skew || 0) >= 145
                            ? 'text-rose-400'
                            : (options_pricing.cboe_skew || 0) >= 135
                              ? 'text-amber-300'
                              : 'text-emerald-400'
                        }`}
                      >
                        {options_pricing.cboe_skew ?? '—'}
                      </div>
                      <div className="text-[10px] opacity-60">
                        &gt;145 = institutional tail-risk hedging
                      </div>
                    </div>

                    <div className="bg-base-300/60 border border-base-content/5 rounded-xl p-2.5">
                      <div className="text-[10px] uppercase opacity-75 flex items-center gap-1">
                        <span>QQQ Put/Call Flow</span>
                        <InfoTip align="right" text="Bugün QQQ'da işlem gören Put adedinin Call adedine oranı (Flow = Akış). 1.00 üstü Put alım paniği, 0.70 altı alıcı iştahı demektir." />
                      </div>
                      <div className="text-base font-black mt-0.5">
                        {options_pricing.pc_vol_ratio !== null && options_pricing.pc_vol_ratio !== undefined
                          ? `${options_pricing.pc_vol_ratio}x Vol`
                          : '—'}
                      </div>
                      <div className="text-[10px] opacity-60">
                        OI Ratio: {options_pricing.pc_oi_ratio ?? '—'}x • ATM IV: {options_pricing.qqq_atm_iv_pct ?? '—'}%
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          SUB-TAB 2: SEKTÖR ROTASYONU (13 ETF EMA/SMA + 35 İÇ SEKTÖR)
         ════════════════════════════════════════════════════════════════ */}
      {subTab === 'sectors' && (
        <div className="space-y-4">
          {/* A. SECTOR ETFs MOVING AVERAGE STACK (EMA 10/20/50/200 + SMA 50/200) */}
          <div className="bg-base-200/60 border border-base-300 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base-content/10 pb-2.5">
              <div>
                <h3 className="text-sm font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                  <span>🔥</span>
                  <span>Sector ETFs — EMA Stack (10/20/50/200) &amp; SMA Benchmarks</span>
                  <InfoTip text="13 ana sektör ETF'sinin canlı EMA10, EMA20, EMA50, EMA200 ve SMA50, SMA200 durumları. Yeşil = fiyat ortalamanın üstünde, kırmızı = altında. Hangi sektörün toparlanmaya başladığını tek bakışta gösterir." />
                </h3>
                <p className="text-[11px] opacity-60">
                  Sorted by 5-Day momentum • Click any sector to jump straight to its active setups
                </p>
              </div>
              <div className="flex items-center gap-2 text-[10px] font-mono opacity-70">
                <span className="text-emerald-400">● Above MA</span>
                <span className="text-rose-400">● Below MA</span>
              </div>
            </div>

            {sectorEtfs.length === 0 ? (
              <div className="py-8 text-center text-xs opacity-60">
                No Sector ETF data yet — click Refresh to sync.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="table table-xs w-full font-mono">
                  <thead>
                    <tr className="text-[10px] uppercase opacity-60 border-b border-base-content/10">
                      <th>Sector ETF</th>
                      <th className="text-right">Price</th>
                      <th className="text-right">1D</th>
                      <th className="text-right">5D</th>
                      <th className="text-right">20D</th>
                      <th className="text-center border-l border-base-content/10">EMA 10</th>
                      <th className="text-center">EMA 20</th>
                      <th className="text-center">EMA 50</th>
                      <th className="text-center">EMA 200</th>
                      <th className="text-center border-l border-base-content/10">SMA 50</th>
                      <th className="text-center">SMA 200</th>
                      <th className="text-right">State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sectorEtfs.map((etf: any) => {
                      const maCell = (val: number | null, above: boolean) => (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            above
                              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25'
                              : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                          }`}
                        >
                          <span>{above ? '▲' : '▼'}</span>
                          <span>{val != null ? `$${Number(val).toFixed(0)}` : '—'}</span>
                        </span>
                      );

                      const stateBadge =
                        etf.trend_state === 'LEADING'
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
                          : etf.trend_state === 'RECOVERING'
                            ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/35'
                            : etf.trend_state === 'PULLBACK'
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/35'
                              : 'bg-rose-500/15 text-rose-300 border-rose-500/30';

                      const etfKeywords = ETF_SECTOR_KEYWORDS[etf.symbol] || [
                        (etf.filter_hint || etf.name || '').toLowerCase(),
                      ];
                      const matchedCount = countMatchingSetups(etfKeywords);

                      return (
                        <tr
                          key={etf.symbol}
                          onClick={() =>
                            onSelectSector &&
                            onSelectSector({
                              label: `${etf.symbol} · ${etf.name}`,
                              keywords: etfKeywords,
                            })
                          }
                          className="hover:bg-base-300/60 cursor-pointer border-b border-base-content/5"
                        >
                          <td>
                            <div className="flex items-center gap-2 font-sans">
                              <span className="font-mono font-black text-xs text-primary">{etf.symbol}</span>
                              <span className="font-semibold text-xs truncate max-w-[125px]">{etf.name}</span>
                              {matchedCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-primary/15 text-primary border border-primary/25 font-mono text-[9px] font-bold">
                                  {matchedCount}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="text-right font-bold">${Number(etf.price || 0).toFixed(2)}</td>
                          <td className={`text-right font-bold ${(etf.change_1d_pct || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {fmtPct(etf.change_1d_pct, true, 1)}
                          </td>
                          <td className={`text-right font-bold ${(etf.change_5d_pct || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {fmtPct(etf.change_5d_pct, true, 1)}
                          </td>
                          <td className={`text-right opacity-85 ${(etf.change_20d_pct || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {fmtPct(etf.change_20d_pct, true, 1)}
                          </td>
                          <td className="text-center border-l border-base-content/10">{maCell(etf.ema10, etf.above_ema10)}</td>
                          <td className="text-center">{maCell(etf.ema20, etf.above_ema20)}</td>
                          <td className="text-center">{maCell(etf.ema50, etf.above_ema50)}</td>
                          <td className="text-center">{maCell(etf.ema200, etf.above_ema200)}</td>
                          <td className="text-center border-l border-base-content/10">{maCell(etf.sma50, etf.above_sma50)}</td>
                          <td className="text-center">{maCell(etf.sma200, etf.above_sma200)}</td>
                          <td className="text-right">
                            <span className={`px-2 py-0.5 rounded border text-[10px] font-extrabold font-sans ${stateBadge}`}>
                              {etf.trend_state}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* B. HEATING UP vs COOLING DOWN HIGHLIGHTS (5D ROTATION VELOCITY) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-emerald-500/[0.06] border border-emerald-500/25 rounded-2xl p-4 space-y-2">
              <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                <span>🚀</span>
                <span>Fastest Heating Up (5D Money Inflow)</span>
                <InfoTip text="Son 5 işlem gününde EMA20 üstüne çıkan hisse oranı en hızlı artan sektörler. Yeni yürümeye başlayan grupları erken yakalar." />
              </div>
              <div className="grid grid-cols-2 gap-2">
                {heatingSectors.map((s) => (
                  <button
                    key={s.sector}
                    type="button"
                    onClick={() =>
                      onSelectSector &&
                      onSelectSector({ label: s.sector, keywords: [String(s.sector).toLowerCase()] })
                    }
                    className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-base-200/80 hover:bg-base-200 border border-emerald-500/20 text-xs cursor-pointer text-left"
                  >
                    <span className="font-semibold truncate max-w-[120px]">{s.sector}</span>
                    <span className="font-mono font-bold text-emerald-400 shrink-0">
                      {(s.delta_5d_ema20_pct || 0) >= 0 ? '+' : ''}
                      {s.delta_5d_ema20_pct ?? 0}%
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-rose-500/[0.06] border border-rose-500/25 rounded-2xl p-4 space-y-2">
              <div className="text-xs font-extrabold uppercase tracking-wider text-rose-400 flex items-center gap-1.5">
                <span>⚠️</span>
                <span>Fastest Cooling Down (5D Money Outflow)</span>
                <InfoTip align="right" text="Son 5 işlem gününde EMA20 üstündeki hisse oranı en sert düşen sektörler. Para çıkan gruplardan uzak durmak için kullanılır." />
              </div>
              <div className="grid grid-cols-2 gap-2">
                {coolingSectors.map((s) => (
                  <button
                    key={s.sector}
                    type="button"
                    onClick={() =>
                      onSelectSector &&
                      onSelectSector({ label: s.sector, keywords: [String(s.sector).toLowerCase()] })
                    }
                    className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-base-200/80 hover:bg-base-200 border border-rose-500/20 text-xs cursor-pointer text-left"
                  >
                    <span className="font-semibold truncate max-w-[120px]">{s.sector}</span>
                    <span className="font-mono font-bold text-rose-400 shrink-0">
                      {(s.delta_5d_ema20_pct || 0) >= 0 ? '+' : ''}
                      {s.delta_5d_ema20_pct ?? 0}%
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* C. FULL 1,620-STOCK INTERNAL SECTOR ROTATION TABLE */}
          <div className="bg-base-200/60 border border-base-300 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base-content/10 pb-2">
              <h3 className="text-sm font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                <span>📊</span>
                <span>Internal Sector Breadth &amp; 5-Day Rotation ({sectors.length} Sectors)</span>
                <InfoTip text="Veritabanımızdaki 1.620 hissenin sektör bazlı EMA10, EMA20, SMA50, SMA200 üstünde kalma oranları ve 5 günlük değişimi. Herhangi bir sektöre tıklayarak o sektördeki hisseleri filtreleyebilirsin." />
              </h3>
              <span className="text-[11px] opacity-60">Click a row to filter setups by sector</span>
            </div>

            <div className="overflow-x-auto max-h-[440px]">
              <table className="table table-xs w-full font-mono">
                <thead className="sticky top-0 bg-base-200 z-10">
                  <tr className="text-[10px] uppercase opacity-65">
                    <th>Sector</th>
                    <th>Rotation</th>
                    <th className="text-right">&gt;EMA10 (Δ5D)</th>
                    <th className="text-right">&gt;EMA20 (Δ5D)</th>
                    <th className="text-right">&gt;SMA50</th>
                    <th className="text-right">&gt;SMA200</th>
                    <th className="text-right">5D Med</th>
                    <th className="text-right">20D Med</th>
                  </tr>
                </thead>
                <tbody>
                  {sectors.map((s) => {
                    const rotBadge =
                      s.rotation_state === 'ROTATING_IN'
                        ? { cls: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/35', label: '🚀 Rotating In' }
                        : s.rotation_state === 'LEADING'
                          ? { cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35', label: '🏆 Leading' }
                          : s.rotation_state === 'COOLING'
                            ? { cls: 'bg-amber-500/20 text-amber-300 border-amber-500/35', label: '⚠️ Cooling' }
                            : { cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30', label: '🔴 Lagging' };

                    const secMatched = countMatchingSetups([String(s.sector).toLowerCase()]);

                    return (
                      <tr
                        key={s.sector}
                        onClick={() =>
                          onSelectSector &&
                          onSelectSector({ label: s.sector, keywords: [String(s.sector).toLowerCase()] })
                        }
                        className="hover:bg-base-300/60 cursor-pointer border-b border-base-content/5"
                      >
                        <td className="font-sans font-bold text-xs">
                          <div className="flex items-center gap-1.5">
                            <span>{s.sector}</span>
                            <span className="opacity-45 font-mono font-normal">({s.total})</span>
                            {secMatched > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-primary/15 text-primary border border-primary/25 font-mono text-[9px] font-bold">
                                {secMatched} setup
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <span className={`px-2 py-0.5 rounded border text-[10px] font-bold font-sans ${rotBadge.cls}`}>
                            {rotBadge.label}
                          </span>
                        </td>
                        <td className="text-right">
                          <span className="font-bold">{s.pct_above_ema10 ?? '—'}%</span>{' '}
                          <span
                            className={`text-[10px] ${
                              (s.delta_5d_ema10_pct || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            ({(s.delta_5d_ema10_pct || 0) >= 0 ? '+' : ''}
                            {s.delta_5d_ema10_pct ?? 0})
                          </span>
                        </td>
                        <td className="text-right">
                          <span className="font-bold">{s.pct_above_ema20 ?? '—'}%</span>{' '}
                          <span
                            className={`text-[10px] ${
                              (s.delta_5d_ema20_pct || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            ({(s.delta_5d_ema20_pct || 0) >= 0 ? '+' : ''}
                            {s.delta_5d_ema20_pct ?? 0})
                          </span>
                        </td>
                        <td className="text-right opacity-85">{s.pct_above_sma50 ?? '—'}%</td>
                        <td className="text-right opacity-75">{s.pct_above_sma200 ?? '—'}%</td>
                        <td className={`text-right font-bold ${(s.median_ret_5d || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {fmtPct(s.median_ret_5d, true, 1)}
                        </td>
                        <td className={`text-right opacity-85 ${(s.median_ret_20d || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {fmtPct(s.median_ret_20d, true, 1)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          SUB-TAB 3: INTERNAL BREADTH & MACRO / OPTIONS DETAIL
         ════════════════════════════════════════════════════════════════ */}
      {subTab === 'internals' && (
        <div className="space-y-4">
      {/* 3. INTERNAL MARKET BREADTH & 1,609-STOCK WAVE BAROMETER */}
      <div className="bg-base-200/60 border border-base-300 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-base-content/10 pb-3">
          <div className="flex items-center gap-2.5">
            <FiLayers className="w-4 h-4 text-cyan-400" />
            <div>
              <h3 className="text-sm font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                <span>Internal Market Breadth &amp; Wave Barometer ({breadth.total_stocks || 1609} Active Stocks)</span>
                <InfoTip text="Sadece endekse değil, veritabanımızdaki 1.600+ hissenin içine bakar. Piyasanın gerçekten geneli mi yükseliyor yoksa sadece birkaç dev şirket mi endeksi tutuyor onu ölçer." />
              </h3>
              <p className="text-xs opacity-60">
                Live breakdown of how many stocks are surfing in Bull Trend, Early Surf, Pullback, or Bear Downtrend
              </p>
            </div>
          </div>

          <span
            className={`px-3 py-1 rounded-full text-xs font-extrabold border ${
              LIGHT_STYLES[breadth.thrust_light]?.badge || LIGHT_STYLES.yellow.badge
            }`}
          >
            {breadth.thrust_state}
          </span>
        </div>

        {/* 4-Zone Stacked Progress Bar */}
        <div className="space-y-2">
          <div className="w-full h-5 rounded-xl overflow-hidden flex bg-base-300 border border-base-content/10 p-0.5 gap-0.5">
            <div
              style={{ width: `${breadth.green_bull_surf_pct || 0}%` }}
              className="bg-emerald-500 h-full rounded-l-lg transition-all"
              title={`Green — Full Bull Surf: ${breadth.green_bull_surf_count} stocks (${breadth.green_bull_surf_pct}%)`}
            />
            <div
              style={{ width: `${breadth.cyan_early_surf_pct || 0}%` }}
              className="bg-cyan-400 h-full transition-all"
              title={`Cyan — Early Surf Turnaround: ${breadth.cyan_early_surf_count} stocks (${breadth.cyan_early_surf_pct}%)`}
            />
            <div
              style={{ width: `${breadth.yellow_pullback_pct || 0}%` }}
              className="bg-amber-400 h-full transition-all"
              title={`Yellow — Pullback / Consolidation: ${breadth.yellow_pullback_count} stocks (${breadth.yellow_pullback_pct}%)`}
            />
            <div
              style={{ width: `${breadth.red_bear_pct || 0}%` }}
              className="bg-rose-500 h-full rounded-r-lg transition-all"
              title={`Red — Bear / Below EMA20 & SMA50: ${breadth.red_bear_count} stocks (${breadth.red_bear_pct}%)`}
            />
          </div>

          {/* 4-Zone Legend Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-xl p-3">
              <div className="flex items-center justify-between text-xs font-bold text-emerald-400">
                <span>🟢 Full Bull Surf</span>
                <span className="font-mono">{breadth.green_bull_surf_pct}%</span>
              </div>
              <div className="text-xl font-mono font-black mt-1">
                {breadth.green_bull_surf_count} <span className="text-xs font-normal opacity-60">stocks</span>
              </div>
              <div className="text-[11px] opacity-60 mt-0.5">Close &gt; EMA10 &gt; EMA20 &amp; &gt; SMA50</div>
            </div>

            <div className="bg-cyan-500/10 border border-cyan-500/25 rounded-xl p-3">
              <div className="flex items-center justify-between text-xs font-bold text-cyan-400">
                <span>🌊 Early Surf Zone</span>
                <span className="font-mono">{breadth.cyan_early_surf_pct}%</span>
              </div>
              <div className="text-xl font-mono font-black mt-1">
                {breadth.cyan_early_surf_count} <span className="text-xs font-normal opacity-60">stocks</span>
              </div>
              <div className="text-[11px] opacity-60 mt-0.5">EMA10 &gt; EMA20 turning up below SMA50</div>
            </div>

            <div className="bg-amber-500/10 border border-amber-500/25 rounded-xl p-3">
              <div className="flex items-center justify-between text-xs font-bold text-amber-400">
                <span>🟡 Pullback / Coiling</span>
                <span className="font-mono">{breadth.yellow_pullback_pct}%</span>
              </div>
              <div className="text-xl font-mono font-black mt-1">
                {breadth.yellow_pullback_count} <span className="text-xs font-normal opacity-60">stocks</span>
              </div>
              <div className="text-[11px] opacity-60 mt-0.5">Testing EMA20 or SMA50 support zone</div>
            </div>

            <div className="bg-rose-500/10 border border-rose-500/25 rounded-xl p-3">
              <div className="flex items-center justify-between text-xs font-bold text-rose-400">
                <span>🔴 Bear / Broken</span>
                <span className="font-mono">{breadth.red_bear_pct}%</span>
              </div>
              <div className="text-xl font-mono font-black mt-1">
                {breadth.red_bear_count} <span className="text-xs font-normal opacity-60">stocks</span>
              </div>
              <div className="text-[11px] opacity-60 mt-0.5">Below both EMA20 and SMA50 (Avoid)</div>
            </div>
          </div>
        </div>

        {/* MA Thermometers */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="bg-base-300/60 border border-base-content/10 rounded-xl p-3">
            <div className="text-[11px] opacity-55 font-bold uppercase">% Above EMA 10</div>
            <div className="flex items-baseline justify-between mt-1">
              <span className="text-xl font-mono font-black">{breadth.pct_above_ema10}%</span>
              <span
                className={`text-xs font-mono font-bold ${
                  breadth.delta_1d_ema10_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {fmtPct(breadth.delta_1d_ema10_pct, true, 1)} (1D)
              </span>
            </div>
            <div className="text-[11px] opacity-50 font-mono mt-0.5">
              {breadth.above_ema10_count} stocks ({breadth.net_ema10_stocks_1d >= 0 ? '+' : ''}
              {breadth.net_ema10_stocks_1d} today)
            </div>
          </div>

          <div className="bg-base-300/60 border border-base-content/10 rounded-xl p-3">
            <div className="text-[11px] opacity-55 font-bold uppercase">% Above EMA 20</div>
            <div className="flex items-baseline justify-between mt-1">
              <span className="text-xl font-mono font-black">{breadth.pct_above_ema20}%</span>
              <span
                className={`text-xs font-mono font-bold ${
                  breadth.delta_1d_ema20_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {fmtPct(breadth.delta_1d_ema20_pct, true, 1)} (1D)
              </span>
            </div>
            <div className="text-[11px] opacity-50 font-mono mt-0.5">
              {breadth.above_ema20_count} stocks ({breadth.net_ema20_stocks_1d >= 0 ? '+' : ''}
              {breadth.net_ema20_stocks_1d} today)
            </div>
          </div>

          <div className="bg-base-300/60 border border-base-content/10 rounded-xl p-3">
            <div className="text-[11px] opacity-55 font-bold uppercase">EMA10 &gt; EMA20 Surf</div>
            <div className="text-xl font-mono font-black text-cyan-400 mt-1">{breadth.pct_ema10_gt_ema20}%</div>
            <div className="text-[11px] opacity-50 font-mono mt-0.5">
              {breadth.ema10_gt_ema20_count} stocks with stacked EMAs
            </div>
          </div>

          <div className="bg-base-300/60 border border-base-content/10 rounded-xl p-3">
            <div className="text-[11px] opacity-55 font-bold uppercase">% Above SMA 50</div>
            <div className="text-xl font-mono font-black mt-1">{breadth.pct_above_sma50}%</div>
            <div className="text-[11px] opacity-50 font-mono mt-0.5">
              {breadth.above_sma50_count} stocks in intermediate uptrend
            </div>
          </div>

          <div className="bg-base-300/60 border border-base-content/10 rounded-xl p-3">
            <div className="text-[11px] opacity-55 font-bold uppercase">% Above SMA 200</div>
            <div className="text-xl font-mono font-black mt-1">{breadth.pct_above_sma200}%</div>
            <div className="text-[11px] opacity-50 font-mono mt-0.5">
              {breadth.above_sma200_count} stocks in Stage-2 long-term bull
            </div>
          </div>
        </div>

        {/* 14-Day Breadth Trajectory + Sector Leaderboard */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-base-content/10">
          <div className="bg-base-300/40 border border-base-content/10 rounded-xl p-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wider opacity-80">
                Recent Breadth Trajectory (% Above EMA10 / EMA20 / SMA50)
              </span>
            </div>
            <p className="text-[11px] opacity-60 mb-2">{breadth.thrust_description}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="text-[10px] uppercase opacity-50 border-b border-base-content/10">
                  <tr>
                    <th className="py-1.5">Date</th>
                    <th className="py-1.5">&gt;EMA10</th>
                    <th className="py-1.5">&gt;EMA20</th>
                    <th className="py-1.5">&gt;SMA50</th>
                    <th className="py-1.5">4-Zone Split</th>
                  </tr>
                </thead>
                <tbody>
                  {[...history14d]
                    .reverse()
                    .slice(0, 7)
                    .map((row) => (
                      <tr key={row.date} className="border-b border-base-content/5">
                        <td className="py-1.5 opacity-80">{row.date}</td>
                        <td
                          className={`py-1.5 font-bold ${
                            row.pct_above_ema10 >= 58
                              ? 'text-emerald-400'
                              : row.pct_above_ema10 >= 45
                              ? 'text-amber-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {row.pct_above_ema10}%
                        </td>
                        <td className="py-1.5">{row.pct_above_ema20}%</td>
                        <td className="py-1.5 opacity-75">{row.pct_above_sma50}%</td>
                        <td className="py-1.5">
                          <div className="w-28 h-2.5 rounded overflow-hidden flex bg-base-300">
                            <div style={{ width: `${row.green_bull_surf_pct}%` }} className="bg-emerald-500" />
                            <div style={{ width: `${row.cyan_early_surf_pct}%` }} className="bg-cyan-400" />
                            <div style={{ width: `${row.yellow_pullback_pct}%` }} className="bg-amber-400" />
                            <div style={{ width: `${row.red_bear_pct}%` }} className="bg-rose-500" />
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-base-300/40 border border-base-content/10 rounded-xl p-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-400 mb-2">
                  🟢 Strongest Sectors (% &gt; EMA20)
                </div>
                <div className="space-y-1.5">
                  {topSectors.map((s) => (
                    <div
                      key={s.sector}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs"
                    >
                      <span className="font-semibold truncate max-w-[135px]" title={s.sector}>
                        {s.sector}
                      </span>
                      <span className="font-mono font-bold text-emerald-400">
                        {s.pct_above_ema20}% <span className="text-[10px] opacity-55">({s.total})</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-rose-400 mb-2">
                  🔴 Weakest Sectors (% &gt; EMA20)
                </div>
                <div className="space-y-1.5">
                  {bottomSectors.map((s) => (
                    <div
                      key={s.sector}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-xs"
                    >
                      <span className="font-semibold truncate max-w-[135px]" title={s.sector}>
                        {s.sector}
                      </span>
                      <span className="font-mono font-bold text-rose-400">
                        {s.pct_above_ema20}% <span className="text-[10px] opacity-55">({s.total})</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4. OPTIONS & VOLATILITY COCKPIT + ACTIVE STRATEGY FUNNEL */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Card A: VIX & Options Pricing Regime */}
        <div
          className={`rounded-2xl border ${
            LIGHT_STYLES[vix.light]?.border || 'border-base-300'
          } bg-base-200/60 p-4 flex flex-col justify-between gap-3`}
        >
          <div className="flex items-start justify-between border-b border-base-content/10 pb-2.5">
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wider text-amber-400">
                Options Volatility &amp; Pricing Regime
              </div>
              <div className="text-[11px] opacity-60 mt-0.5">{vix.regime}</div>
            </div>
            <TrafficLightHousing activeLight={vix.light} size="sm" />
          </div>

          <div className="grid grid-cols-3 gap-2 font-mono">
            <div className="bg-base-300/60 border border-base-content/10 rounded-xl p-2.5">
              <div className="text-[10px] opacity-55 uppercase">CBOE VIX</div>
              <div className="text-lg font-black">{vix.price ?? '—'}</div>
              <div className={`text-[10px] font-bold ${(vix.change_1d_pct || 0) <= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {fmtPct(vix.change_1d_pct)}
              </div>
            </div>

            <div className="bg-base-300/60 border border-base-content/10 rounded-xl p-2.5">
              <div className="text-[10px] opacity-75 uppercase flex items-center gap-1">
                <span>Universe Med IV</span>
                <InfoTip text="1.600+ hissenin ortanca opsiyon volatilitesi (IV). Yüksek IV prim satmayı (Wheel / CSP) kârlı yapar; düşük IV opsiyon almayı ucuzlatır." />
              </div>
              <div className="text-lg font-black text-amber-400">
                {setups.options_wheel?.universe_median_iv_pct ?? '—'}%
              </div>
              <div className="text-[10px] opacity-55">
                Avg: {setups.options_wheel?.universe_avg_iv_pct ?? '—'}%
              </div>
            </div>

            <div className="bg-base-300/60 border border-base-content/10 rounded-xl p-2.5">
              <div className="text-[10px] opacity-55 uppercase">Wheel Ready</div>
              <div className="text-lg font-black text-emerald-400">
                {setups.options_wheel?.wheel_fit_pass_count ?? 0}
              </div>
              <div className="text-[10px] opacity-55">
                Prime IV: {setups.options_wheel?.prime_iv_35_75_count ?? 0}
              </div>
            </div>
          </div>

          <div className="text-xs opacity-85 bg-base-300/50 border border-base-content/10 rounded-xl p-2.5">
            <strong className="text-amber-400">{vix.options_mode_badge}:</strong> {vix.options_playbook}
          </div>
        </div>

        {/* Card B: VIX Term Structure & Credit Appetite */}
        <div
          className={`rounded-2xl border ${
            LIGHT_STYLES[term.light]?.border || 'border-base-300'
          } bg-base-200/60 p-4 flex flex-col justify-between gap-3`}
        >
          <div className="flex items-start justify-between border-b border-base-content/10 pb-2.5">
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-1">
                <span>VIX Term Structure &amp; Smart-Money Credit</span>
                <InfoTip text="VIX 9D (9 günlük korku) > VIX (30 gün) > VIX 3M (90 gün) olursa 'Backwardation' yani yakın tarihli panik var demektir. HYG ise riskli şirket tahvilleridir; büyük para borsadan önce tahvilden kaçar." />
              </div>
              <div className={`text-[11px] font-bold mt-0.5 ${LIGHT_STYLES[term.light]?.text}`}>
                {term.state}
              </div>
            </div>
            <TrafficLightHousing activeLight={term.light} size="sm" />
          </div>

          <div className="grid grid-cols-3 gap-2 font-mono text-center">
            <div className="bg-base-300/60 border border-base-content/10 rounded-xl p-2">
              <div className="text-[10px] opacity-55">VIX 9D (Short)</div>
              <div className="text-base font-black mt-0.5">{term.vix9d ?? '—'}</div>
            </div>
            <div className="bg-base-300/60 border border-base-content/10 rounded-xl p-2">
              <div className="text-[10px] opacity-55">VIX (30-Day)</div>
              <div className="text-base font-black mt-0.5">{term.vix ?? '—'}</div>
            </div>
            <div className="bg-base-300/60 border border-base-content/10 rounded-xl p-2">
              <div className="text-[10px] opacity-55">VIX 3M (90-Day)</div>
              <div className="text-base font-black mt-0.5">{term.vix3m ?? '—'}</div>
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-base-300/60 border border-base-content/10">
              <span className="opacity-70">High-Yield Credit (HYG):</span>
              <span className={`font-mono font-bold ${credit.above_ema20 ? 'text-emerald-400' : 'text-rose-400'}`}>
                ${credit.price} ({credit.above_ema20 ? '🟢 > EMA20 Risk-On' : '🔴 < EMA20 Stress'})
              </span>
            </div>
            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-base-300/60 border border-base-content/10">
              <span className="opacity-70">10Y Yield (^TNX) &amp; Dollar (DXY):</span>
              <span className="font-mono">
                TNX: <b>{rates.tnx_10y?.price ?? '—'}%</b> • DXY: <b>{rates.dxy_dollar?.price ?? '—'}</b>
              </span>
            </div>
          </div>
        </div>

        {/* Card C: Today's Filtered Swing Setup Funnel */}
        <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/[0.05] p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between border-b border-base-content/10 pb-2.5">
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-400">
                Active Strategy Funnel (Today&apos;s Radar)
              </div>
              <div className="text-[11px] opacity-60 mt-0.5">
                Filtered setups passing strict Phase 1/2 &amp; Flag rules
              </div>
            </div>
            <FiTrendingUp className="w-4 h-4 text-indigo-400" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="bg-base-300/60 border border-indigo-500/25 rounded-xl p-3 flex flex-col justify-between">
              <div className="text-xs font-bold text-indigo-400">⚡ Qullamaggie</div>
              <div className="text-2xl font-mono font-black mt-1">
                {setups.qullamaggie?.active_total ?? 0}{' '}
                <span className="text-xs font-normal opacity-60">active</span>
              </div>
              <div className="text-[11px] opacity-70 font-mono mt-1">
                Cand: <b>{setups.qullamaggie?.candidates ?? 0}</b> • Watch: <b>{setups.qullamaggie?.watch ?? 0}</b>
              </div>
              <div className="text-[11px] text-emerald-400 font-mono mt-0.5">
                Sweet Spot (70–88): <b>{setups.qullamaggie?.sweet_spot_70_88 ?? 0}</b>
              </div>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('active')}
                  className="mt-2 w-full py-1.5 rounded-lg bg-indigo-600/30 hover:bg-indigo-600/50 border border-indigo-500/40 text-xs font-bold text-indigo-300 cursor-pointer transition-all"
                >
                  Open Qullamaggie &rarr;
                </button>
              )}
            </div>

            <div className="bg-base-300/60 border border-cyan-500/25 rounded-xl p-3 flex flex-col justify-between">
              <div className="text-xs font-bold text-cyan-400">🌊 Early Surf (Ph 1 &amp; 2)</div>
              <div className="text-2xl font-mono font-black mt-1">
                {setups.early_surf?.active_total ?? 0}{' '}
                <span className="text-xs font-normal opacity-60">active</span>
              </div>
              <div className="text-[11px] opacity-70 font-mono mt-1">
                Ph1: <b className="text-cyan-400">{setups.early_surf?.phase_1_pre_cross ?? 0}</b> • Ph2:{' '}
                <b className="text-emerald-400">{setups.early_surf?.phase_2_bridge_cross ?? 0}</b>
              </div>
              <div className="text-[11px] text-emerald-400 font-mono mt-0.5">
                Sweet Spot (70–88): <b>{setups.early_surf?.sweet_spot_70_88 ?? 0}</b>
              </div>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('early_surf')}
                  className="mt-2 w-full py-1.5 rounded-lg bg-cyan-600/30 hover:bg-cyan-600/50 border border-cyan-500/40 text-xs font-bold text-cyan-300 cursor-pointer transition-all"
                >
                  Open Early Surf &rarr;
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          SUB-TAB 4: KRİPTO DASHBOARD & TOP-60 SCANNER
         ════════════════════════════════════════════════════════════════ */}
      {subTab === 'crypto' && (
        <CryptoDashboardTab initialData={initialCrypto} />
      )}
    </div>
  );
}
