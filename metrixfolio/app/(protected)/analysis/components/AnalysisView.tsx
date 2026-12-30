'use client';

import React, { useState, useMemo, useEffect, useDeferredValue } from 'react';
import {
  FiSearch,
  FiX,
  FiFilter,
  FiTrendingUp,
  FiActivity,
  FiRotateCcw,
  FiShield,
  FiPlus,
  FiCheck,
  FiAlertTriangle,
  FiMessageSquare,
  FiTrash2,
  FiCopy,
  FiEdit2,
  FiDollarSign,
  FiClock,
  FiPauseCircle,
  FiArrowUpRight,
} from 'react-icons/fi';
import { useAuth } from '@/context/AuthProvider';
import {
  AnalysisPosition,
  PublicStockNote,
  getUserAnalysisDataAction,
  saveUserRiskLimitAction,
  openAnalysisPositionAction,
  updatePositionStopAction,
  recordPartialSellAction,
  triggerStopHitAction,
  deleteAnalysisPositionAction,
  addStockNoteAction,
  deleteStockNoteAction,
} from '@/actions/analysis';
import MarketStatusTab, { SectorFilterSelection } from './MarketStatusTab';

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return '—';
  try {
    const clean = dateStr.split('T')[0];
    const parts = clean.split('-');
    if (parts.length === 3) {
      const year = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1;
      const day = parseInt(parts[2], 10);
      const d = new Date(Date.UTC(year, month, day));
      return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    }
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  } catch {
    return dateStr;
  }
}

function formatPctBadge(val: number | null | undefined, label: string) {
  if (val === null || val === undefined || isNaN(Number(val))) {
    return (
      <span className="px-1.5 py-0.5 rounded bg-base-200 text-base-content/50 font-mono text-[11px]">
        {label}: —
      </span>
    );
  }
  const num = Number(val);
  const sign = num > 0 ? '+' : '';
  const color =
    num > 0
      ? 'bg-success/15 text-success border-success/25'
      : num < 0
        ? 'bg-error/15 text-error border-error/25'
        : 'bg-base-200 text-base-content/70 border-base-300';
  return (
    <span className={`px-1.5 py-0.5 rounded border font-mono font-semibold text-[11px] ${color}`}>
      {label}: {sign}{num.toFixed(1)}%
    </span>
  );
}

function formatUsd(val: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0);
}

function getConvictionStyle(tier?: string) {
  if (tier === 'A+') {
    return {
      badge: 'bg-amber-500/20 border-amber-400/50 text-amber-300 shadow-xs',
      pill: 'bg-amber-500/15 border-amber-500/35 text-amber-300',
      card: 'border-amber-500/45 bg-gradient-to-br from-amber-500/[0.09] via-base-100 to-base-100',
      icon: '🏆',
      label: 'A+ CONVICTION',
    };
  }
  if (tier === 'A') {
    return {
      badge: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400',
      pill: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400',
      card: 'border-emerald-500/35 bg-gradient-to-br from-emerald-500/[0.06] via-base-100 to-base-100',
      icon: '🔥',
      label: 'A CONVICTION',
    };
  }
  if (tier === 'B') {
    return {
      badge: 'bg-indigo-500/15 border-indigo-500/35 text-indigo-300',
      pill: 'bg-indigo-500/10 border-indigo-500/25 text-indigo-300',
      card: 'border-indigo-500/30 bg-base-100',
      icon: '⚡',
      label: 'B TIER',
    };
  }
  return {
    badge: 'bg-base-200 border-base-300 text-base-content/60',
    pill: 'bg-base-200 border-base-300 text-base-content/60',
    card: 'border-base-300 bg-base-100',
    icon: '•',
    label: 'C TIER',
  };
}

interface AnalysisViewProps {
  initialAssets: any[];
  initialDropped?: any[];
  initialMarketStatus?: any;
  initialCrypto?: any;
}

export default function AnalysisView({
  initialAssets,
  initialDropped = [],
  initialMarketStatus = null,
  initialCrypto = null,
}: AnalysisViewProps) {
  const { user, dataUid } = useAuth();

  // Local state of assets so notes update optimistically
  const [assets, setAssets] = useState<any[]>(initialAssets);
  useEffect(() => {
    setAssets(initialAssets);
  }, [initialAssets]);

  // Top Tabs: 'status' (Market Status) | 'active' (Qullamaggie) | 'early_surf' (Early Surf) | 'episodic_pivot' (Post-EP) | 'dropped' | 'trades'
  const [activeTab, setActiveTab] = useState<'status' | 'active' | 'early_surf' | 'episodic_pivot' | 'dropped' | 'trades'>('status');
  const [statusSubTab, setStatusSubTab] = useState<'overview' | 'sectors' | 'internals' | 'crypto'>('overview');
  const [selectedSectorFilter, setSelectedSectorFilter] = useState<SectorFilterSelection | null>(null);

  // Filter & Sort State (Default: newest_wave so new analyses appear at top, older ones at bottom)
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [qullaFilter, setQullaFilter] = useState<
    | 'all'
    | 'conviction_a_plus'
    | 'conviction_a'
    | 'candidate'
    | 'upgraded'
    | 'watch'
    | 'active_only'
    | 'paused_only'
    | 'score_90'
    | 'score_80'
    | 'score_70'
  >('all');
  const [earlySurfFilter, setEarlySurfFilter] = useState<
    | 'all'
    | 'conviction_a_plus'
    | 'conviction_a'
    | 'candidate'
    | 'watch'
    | 'active_only'
    | 'paused_only'
    | 'score_90'
    | 'score_80'
    | 'score_70'
  >('all');
  const [fundFilter, setFundFilter] = useState<'all' | 'score_70' | 'score_60' | 'score_50' | 'score_40'>('all');
  const [sortBy, setSortBy] = useState<
    | 'newest_wave'
    | 'conviction_desc'
    | 'oldest_wave'
    | 'qulla_score_desc'
    | 'fund_score_desc'
    | 'perf_1d_desc'
    | 'perf_1w_desc'
    | 'symbol_asc'
  >('conviction_desc');
  const [onlyMyOpenTrades, setOnlyMyOpenTrades] = useState(false);

  // User Risk & Positions State
  const [totalPortfolioUsd, setTotalPortfolioUsd] = useState<number>(0);
  const [riskLimitPct, setRiskLimitPct] = useState<number>(5);
  const [positions, setPositions] = useState<AnalysisPosition[]>([]);
  const [loadingUserData, setLoadingUserData] = useState<boolean>(false);
  const [savingRisk, setSavingRisk] = useState<boolean>(false);

  // Trade Modals State
  const [openTradeModalAsset, setOpenTradeModalAsset] = useState<any | null>(null);
  const [tradeEntryPrice, setTradeEntryPrice] = useState<string>('');
  const [tradeShares, setTradeShares] = useState<string>('');
  const [tradeStopPrice, setTradeStopPrice] = useState<string>('');
  const [tradeNote, setTradeNote] = useState<string>('');
  const [submittingTrade, setSubmittingTrade] = useState<boolean>(false);

  // Partial Sell Modal State
  const [partialSellPos, setPartialSellPos] = useState<AnalysisPosition | null>(null);
  const [sellSharesInput, setSellSharesInput] = useState<string>('');
  const [sellPriceInput, setSellPriceInput] = useState<string>('');
  const [sellNoteInput, setSellNoteInput] = useState<string>('');

  // Stop Hit Modal State
  const [stopHitPos, setStopHitPos] = useState<AnalysisPosition | null>(null);
  const [stopHitPriceInput, setStopHitPriceInput] = useState<string>('');

  // Inline Stop Edit State
  const [editingStopPosId, setEditingStopPosId] = useState<string | null>(null);
  const [editingStopValue, setEditingStopValue] = useState<string>('');

  // Inline Note Input per Symbol
  const [openNoteBoxSym, setOpenNoteBoxSym] = useState<string | null>(null);
  const [noteInputBySym, setNoteInputBySym] = useState<Record<string, string>>({});
  const [submittingNoteSym, setSubmittingNoteSym] = useState<string | null>(null);

  // Copy feedback
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);

  // Compact vs Expanded stock cards (default: compact 2-row cards for easy scanning)
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [expandAllCards, setExpandAllCards] = useState<boolean>(false);

  const toggleCardExpand = (symbol: string) => {
    setExpandedCards((prev) => ({ ...prev, [symbol]: !prev[symbol] }));
  };

  // Fetch user portfolio value, risk limit, and swing positions
  useEffect(() => {
    let active = true;
    async function loadUserAnalysisData() {
      if (!dataUid) return;
      setLoadingUserData(true);
      try {
        const res = await getUserAnalysisDataAction(dataUid);
        if (active) {
          setTotalPortfolioUsd(res.totalPortfolioUsd);
          setRiskLimitPct(res.riskLimitPct);
          setPositions(res.positions);
        }
      } finally {
        if (active) setLoadingUserData(false);
      }
    }
    loadUserAnalysisData();
    return () => {
      active = false;
    };
  }, [dataUid]);

  const userDisplayName = useMemo(() => {
    if (!user) return 'Trader';
    if (user.displayName) return user.displayName;
    if (user.email) return user.email.split('@')[0];
    return 'Trader';
  }, [user]);

  // Map open positions by symbol
  const openPositionsBySymbol = useMemo(() => {
    const map = new Map<string, AnalysisPosition[]>();
    for (const p of positions) {
      if (p.status === 'OPEN' && p.remaining_shares > 0) {
        const sym = p.symbol.toUpperCase();
        if (!map.has(sym)) map.set(sym, []);
        map.get(sym)!.push(p);
      }
    }
    return map;
  }, [positions]);

  // Map latest prices by symbol
  const latestPriceBySymbol = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of assets) {
      const p = Number(a.analysis?.qullamaggie?.price ?? a.analysis?.fundamentals?.price ?? 0);
      if (p > 0) map.set(a.symbol, p);
    }
    for (const d of initialDropped) {
      if (!map.has(d.symbol) && Number(d.price) > 0) {
        map.set(d.symbol, Number(d.price));
      }
    }
    return map;
  }, [assets, initialDropped]);

  // ── RISK INDEX CALCULATIONS ───────────────────────────────────
  const riskMetrics = useMemo(() => {
    const maxBudgetUsd = totalPortfolioUsd * (riskLimitPct / 100);
    let totalOpenRiskUsd = 0;
    let totalOpenAllocatedUsd = 0;
    let totalUnrealizedPnlUsd = 0;
    let openPositionsCount = 0;

    for (const p of positions) {
      if (p.status === 'OPEN' && p.remaining_shares > 0) {
        openPositionsCount++;
        const riskPerShare = Math.max(0, p.entry_price - p.stop_price);
        const posRisk = riskPerShare * p.remaining_shares;
        totalOpenRiskUsd += posRisk;

        const curPrice = latestPriceBySymbol.get(p.symbol) ?? p.entry_price;
        totalOpenAllocatedUsd += curPrice * p.remaining_shares;
        totalUnrealizedPnlUsd += (curPrice - p.entry_price) * p.remaining_shares;
      }
    }

    const totalRealizedPnlUsd = positions.reduce((sum, p) => sum + (Number(p.realized_pnl_usd) || 0), 0);
    const portfolioRiskPct = totalPortfolioUsd > 0 ? (totalOpenRiskUsd / totalPortfolioUsd) * 100 : 0;
    const budgetUsedPct = maxBudgetUsd > 0 ? (totalOpenRiskUsd / maxBudgetUsd) * 100 : 0;
    const remainingBudgetUsd = Math.max(0, maxBudgetUsd - totalOpenRiskUsd);

    let zoneLabel = 'LOW RISK (SAFE)';
    let zoneColor = 'text-emerald-400';
    let zoneBg = 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400';
    let strokeColor = '#10b981';

    if (budgetUsedPct > 100) {
      zoneLabel = 'OVER-RISKED (LIMIT EXCEEDED)';
      zoneColor = 'text-error';
      zoneBg = 'bg-error/15 border-error/30 text-error';
      strokeColor = '#ef4444';
    } else if (budgetUsedPct >= 75) {
      zoneLabel = 'HIGH RISK (NEAR LIMIT)';
      zoneColor = 'text-orange-400';
      zoneBg = 'bg-orange-500/15 border-orange-500/30 text-orange-400';
      strokeColor = '#f97316';
    } else if (budgetUsedPct >= 40) {
      zoneLabel = 'MODERATE RISK (OPTIMAL)';
      zoneColor = 'text-amber-400';
      zoneBg = 'bg-amber-500/15 border-amber-500/30 text-amber-400';
      strokeColor = '#f59e0b';
    }

    return {
      maxBudgetUsd,
      totalOpenRiskUsd,
      totalOpenAllocatedUsd,
      totalUnrealizedPnlUsd,
      totalRealizedPnlUsd,
      openPositionsCount,
      portfolioRiskPct,
      budgetUsedPct,
      remainingBudgetUsd,
      zoneLabel,
      zoneColor,
      zoneBg,
      strokeColor,
    };
  }, [totalPortfolioUsd, riskLimitPct, positions, latestPriceBySymbol]);

  const handleRiskLimitChange = async (newPct: number) => {
    const clamped = Math.min(10, Math.max(1, Math.round(newPct)));
    setRiskLimitPct(clamped);
    if (!dataUid) return;
    setSavingRisk(true);
    try {
      await saveUserRiskLimitAction(dataUid, clamped);
    } finally {
      setSavingRisk(false);
    }
  };

  const isAssetUpgraded = (q: any): boolean => {
    if (!q) return false;
    if (q.upgraded_to_candidate) return true;
    const hist = Array.isArray(q.history) ? q.history : [];
    const hadWatch = q.wave_initial_status === 'watch' || hist.some((h: any) => h?.status === 'watch');
    const hadCandidate =
      q.status === 'candidate' || q.wave_peak_status === 'candidate' || hist.some((h: any) => h?.status === 'candidate');
    return Boolean(hadWatch && hadCandidate);
  };

  // ── CONVICTION HELPER & FILTER / SORT ASSETS ──────────────────
  const isEarlySurfTab = activeTab === 'early_surf';
  const isEpTab = activeTab === 'episodic_pivot';

  const getSetupForMode = (asset: any, mode: 'qullamaggie' | 'early_surf' | 'episodic_pivot') => {
    if (mode === 'early_surf') return asset?.analysis?.early_surf;
    if (mode === 'episodic_pivot') return asset?.analysis?.episodic_pivot;
    return asset?.analysis?.qullamaggie;
  };

  const currentMode: 'qullamaggie' | 'early_surf' | 'episodic_pivot' = isEarlySurfTab
    ? 'early_surf'
    : isEpTab
      ? 'episodic_pivot'
      : 'qullamaggie';

  const getSetupConviction = (asset: any, mode: boolean | 'qullamaggie' | 'early_surf' | 'episodic_pivot') => {
    const resolvedMode =
      typeof mode === 'boolean' ? (mode ? 'early_surf' : 'qullamaggie') : mode;
    const setup = getSetupForMode(asset, resolvedMode);
    if (!setup) return { score: 0, tier: 'C', breakdown: null, tags: [] };
    if (setup.conviction && typeof setup.conviction.score === 'number') {
      return setup.conviction;
    }
    const rawScore = Number(setup.conviction_score ?? setup.score ?? 0);
    const lifecycle = setup.lifecycle_status || 'active';
    const effScore = lifecycle === 'paused' ? Math.max(0, rawScore - 8) : rawScore;
    let tier = setup.conviction_tier || 'C';
    if (!setup.conviction_tier) {
      if (effScore >= 85 && setup.status === 'candidate' && lifecycle !== 'paused') tier = 'A+';
      else if (effScore >= 74) tier = 'A';
      else if (effScore >= 62) tier = 'B';
    }
    return {
      score: effScore,
      tier,
      sector: setup.sector || asset?.analysis?.sector || 'Unknown',
      adr_pct: setup.adr_pct || 0,
      suggested_stop: setup.suggested_stop || null,
      risk_pct: setup.risk_pct || null,
      breakdown: null,
      tags: [],
    };
  };

  const filteredAssets = useMemo(() => {
    return assets
      .filter((asset) => {
        const qullamaggie = asset.analysis?.qullamaggie;
        const earlySurf = asset.analysis?.early_surf;
        const epSetup = asset.analysis?.episodic_pivot;
        const fundamentals = asset.analysis?.fundamentals;

        if (isEarlySurfTab) {
          if (!earlySurf) return false;
          const esScore = Number(earlySurf.score) || 0;
          const esStatus = earlySurf.status;
          if (esStatus === 'no_setup' || (esStatus !== 'candidate' && esStatus !== 'watch') || esScore <= 0) {
            return false;
          }
        } else if (isEpTab) {
          if (!epSetup) return false;
          const epScore = Number(epSetup.score) || 0;
          const epStatus = epSetup.status;
          if (epStatus === 'no_setup' || (epStatus !== 'candidate' && epStatus !== 'watch') || epScore <= 0) {
            return false;
          }
        } else {
          if (!qullamaggie) return false;
          const qScore = Number(qullamaggie.score) || 0;
          const qStatus = qullamaggie.status;
          if (qStatus === 'no_setup' || (qStatus !== 'candidate' && qStatus !== 'watch') || qScore <= 0) {
            return false;
          }
        }

        if (onlyMyOpenTrades && !openPositionsBySymbol.has(asset.symbol)) {
          return false;
        }

        if (selectedSectorFilter && selectedSectorFilter.keywords.length > 0) {
          let fundReasonsSec: any = {};
          try {
            if (fundamentals?.reason) {
              fundReasonsSec =
                typeof fundamentals.reason === 'string' ? JSON.parse(fundamentals.reason) : fundamentals.reason;
            }
          } catch {}
          const assetSec = String(
            qullamaggie?.sector ||
              earlySurf?.sector ||
              epSetup?.sector ||
              asset.analysis?.sector ||
              fundReasonsSec.sector ||
              ''
          ).toLowerCase();
          if (!assetSec || !selectedSectorFilter.keywords.some((kw) => assetSec.includes(kw.toLowerCase()))) {
            return false;
          }
        }

        if (deferredSearchQuery.trim()) {
          const query = deferredSearchQuery.trim().toLowerCase();
          const sym = (asset.symbol || '').toLowerCase();
          let fundReasons: any = {};
          try {
            if (fundamentals?.reason) {
              fundReasons = typeof fundamentals.reason === 'string' ? JSON.parse(fundamentals.reason) : fundamentals.reason;
            }
          } catch {}
          const sector = (
            qullamaggie?.sector ||
            earlySurf?.sector ||
            asset.analysis?.sector ||
            fundReasons.sector ||
            ''
          ).toLowerCase();
          if (!sym.includes(query) && !sector.includes(query)) return false;
        }

        const conv = getSetupConviction(asset, currentMode);

        if (!isEarlySurfTab && !isEpTab && qullaFilter !== 'all') {
          if (!qullamaggie) return false;
          const qScore = Number(qullamaggie.score) || 0;
          const qStatus = qullamaggie.status;
          const lifecycle = qullamaggie.lifecycle_status || 'active';

          if (qullaFilter === 'conviction_a_plus' && conv.tier !== 'A+') return false;
          if (qullaFilter === 'conviction_a' && conv.tier !== 'A+' && conv.tier !== 'A') return false;
          if (qullaFilter === 'candidate' && qStatus !== 'candidate') return false;
          if (qullaFilter === 'upgraded' && !isAssetUpgraded(qullamaggie)) return false;
          if (qullaFilter === 'watch' && qStatus !== 'watch') return false;
          if (qullaFilter === 'active_only' && lifecycle !== 'active') return false;
          if (qullaFilter === 'paused_only' && lifecycle !== 'paused') return false;
          if (qullaFilter === 'score_90' && qScore < 90) return false;
          if (qullaFilter === 'score_80' && qScore < 80) return false;
          if (qullaFilter === 'score_70' && qScore < 70) return false;
        }

        if (isEarlySurfTab && earlySurfFilter !== 'all') {
          if (!earlySurf) return false;
          const esScore = Number(earlySurf.score) || 0;
          const esStatus = earlySurf.status;
          const lifecycle = earlySurf.lifecycle_status || 'active';

          if (earlySurfFilter === 'conviction_a_plus' && conv.tier !== 'A+') return false;
          if (earlySurfFilter === 'conviction_a' && conv.tier !== 'A+' && conv.tier !== 'A') return false;
          if (earlySurfFilter === 'candidate' && esStatus !== 'candidate') return false;
          if (earlySurfFilter === 'watch' && esStatus !== 'watch') return false;
          if (earlySurfFilter === 'active_only' && lifecycle !== 'active') return false;
          if (earlySurfFilter === 'paused_only' && lifecycle !== 'paused') return false;
          if (earlySurfFilter === 'score_90' && esScore < 90) return false;
          if (earlySurfFilter === 'score_80' && esScore < 80) return false;
          if (earlySurfFilter === 'score_70' && esScore < 70) return false;
        }

        if (fundFilter !== 'all') {
          if (!fundamentals) return false;
          const fScore = Number(fundamentals.score) || 0;
          if (fundFilter === 'score_70' && fScore < 70) return false;
          if (fundFilter === 'score_60' && fScore < 60) return false;
          if (fundFilter === 'score_50' && fScore < 50) return false;
          if (fundFilter === 'score_40' && fScore < 40) return false;
        }

        return true;
      })
      .sort((a, b) => {
        const targetA = isEarlySurfTab ? a.analysis?.early_surf || {} : a.analysis?.qullamaggie || {};
        const targetB = isEarlySurfTab ? b.analysis?.early_surf || {} : b.analysis?.qullamaggie || {};
        const targetScoreA = Number(targetA.score) || 0;
        const targetScoreB = Number(targetB.score) || 0;
        const convA = getSetupConviction(a, isEarlySurfTab).score || 0;
        const convB = getSetupConviction(b, isEarlySurfTab).score || 0;
        const fScoreA = Number(a.analysis?.fundamentals?.score) || 0;
        const fScoreB = Number(b.analysis?.fundamentals?.score) || 0;

        // Wave start date fallback to earliest history date
        const waveStartA =
          targetA.wave_start_date ||
          (Array.isArray(targetA.history) && targetA.history.length > 0 ? targetA.history[targetA.history.length - 1].date : '1970-01-01');
        const waveStartB =
          targetB.wave_start_date ||
          (Array.isArray(targetB.history) && targetB.history.length > 0 ? targetB.history[targetB.history.length - 1].date : '1970-01-01');

        const perfA = a.analysis?.performance || targetA.performance || {};
        const perfB = b.analysis?.performance || targetB.performance || {};

        if (sortBy === 'conviction_desc') {
          if (convB !== convA) return convB - convA;
          return targetScoreB - targetScoreA;
        }
        if (sortBy === 'newest_wave') {
          if (waveStartA !== waveStartB) return waveStartB.localeCompare(waveStartA);
          const lifeA = targetA.lifecycle_status === 'paused' ? 0 : 1;
          const lifeB = targetB.lifecycle_status === 'paused' ? 0 : 1;
          if (lifeA !== lifeB) return lifeB - lifeA;
          if (convB !== convA) return convB - convA;
          return targetScoreB - targetScoreA;
        }
        if (sortBy === 'oldest_wave') {
          if (waveStartA !== waveStartB) return waveStartA.localeCompare(waveStartB);
          return targetScoreB - targetScoreA;
        }
        if (sortBy === 'qulla_score_desc') return targetScoreB - targetScoreA;
        if (sortBy === 'fund_score_desc') return fScoreB - fScoreA;
        if (sortBy === 'perf_1d_desc') return (Number(perfB.d1) || -999) - (Number(perfA.d1) || -999);
        if (sortBy === 'perf_1w_desc') return (Number(perfB.w1) || -999) - (Number(perfA.w1) || -999);
        if (sortBy === 'symbol_asc') return (a.symbol || '').localeCompare(b.symbol || '');
        return 0;
      });
  }, [assets, isEarlySurfTab, isEpTab, currentMode, deferredSearchQuery, selectedSectorFilter, qullaFilter, earlySurfFilter, fundFilter, sortBy, onlyMyOpenTrades, openPositionsBySymbol]);

  // Top 3 Trigger Candidates for the active tab (Active today, highest Conviction Score)
  const topConvictionPicks = useMemo(() => {
    return assets
      .filter((asset) => {
        const s = getSetupForMode(asset, currentMode);
        if (!s || (s.status !== 'candidate' && s.status !== 'watch') || Number(s.score) <= 0) return false;
        return (s.lifecycle_status || 'active') === 'active';
      })
      .map((asset) => ({
        asset,
        setup: getSetupForMode(asset, currentMode),
        conviction: getSetupConviction(asset, currentMode),
      }))
      .sort((a, b) => {
        const aCand = a.setup?.status === 'candidate' ? 1 : 0;
        const bCand = b.setup?.status === 'candidate' ? 1 : 0;
        if (bCand !== aCand) return bCand - aCand;
        if (b.conviction.score !== a.conviction.score) return b.conviction.score - a.conviction.score;
        return (Number(b.setup?.score) || 0) - (Number(a.setup?.score) || 0);
      })
      .slice(0, 3);
  }, [assets, currentMode]);

  const topTabSectors = useMemo(() => {
    const countsBySec = new Map<string, number>();
    for (const a of assets) {
      const s = getSetupForMode(a, currentMode);
      if (!s || (s.status !== 'candidate' && s.status !== 'watch') || Number(s.score) <= 0) continue;
      const sec = s.sector || a.analysis?.sector || '';
      if (!sec || sec === 'Unknown') continue;
      countsBySec.set(sec, (countsBySec.get(sec) || 0) + 1);
    }
    return [...countsBySec.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 7);
  }, [assets, currentMode]);

  const isFiltered =
    searchQuery.trim() !== '' ||
    selectedSectorFilter !== null ||
    (!isEarlySurfTab && qullaFilter !== 'all') ||
    (isEarlySurfTab && earlySurfFilter !== 'all') ||
    fundFilter !== 'all' ||
    onlyMyOpenTrades;

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedSectorFilter(null);
    setQullaFilter('all');
    setEarlySurfFilter('all');
    setFundFilter('all');
    setOnlyMyOpenTrades(false);
    setSortBy('conviction_desc');
  };

  // Counts
  const counts = useMemo(() => {
    let candidate = 0;
    let upgraded = 0;
    let watch = 0;
    let activeToday = 0;
    let paused = 0;
    let totalEligible = 0;
    let qullaAPlus = 0;
    let qullaATier = 0;

    let esCandidate = 0;
    let esWatch = 0;
    let esActiveToday = 0;
    let esPaused = 0;
    let esTotal = 0;
    let esAPlus = 0;
    let esATier = 0;
    let epTotal = 0;
    let epCandidate = 0;
    let epAPlus = 0;

    for (const a of assets) {
      const q = a.analysis?.qullamaggie;
      if (q && (Number(q.score) || 0) > 0) {
        totalEligible++;
        const qConv = getSetupConviction(a, false);
        if (qConv.tier === 'A+') qullaAPlus++;
        if (qConv.tier === 'A+' || qConv.tier === 'A') qullaATier++;
        if (q.status === 'candidate') candidate++;
        if (isAssetUpgraded(q)) upgraded++;
        if (q.status === 'watch') watch++;
        if (q.lifecycle_status === 'paused') paused++;
        else activeToday++;
      }

      const es = a.analysis?.early_surf;
      if (es && (Number(es.score) || 0) > 0) {
        esTotal++;
        const esConv = getSetupConviction(a, true);
        if (esConv.tier === 'A+') esAPlus++;
        if (esConv.tier === 'A+' || esConv.tier === 'A') esATier++;
        if (es.status === 'candidate') esCandidate++;
        if (es.status === 'watch') esWatch++;
        if (es.lifecycle_status === 'paused') esPaused++;
        else esActiveToday++;
      }
      const ep = a.analysis?.episodic_pivot;
      if (ep && (Number(ep.score) || 0) > 0) {
        epTotal++;
        const epConv = getSetupConviction(a, 'episodic_pivot');
        if (epConv.tier === 'A+') epAPlus++;
        if (ep.status === 'candidate') epCandidate++;
      }
    }
    return {
      candidate,
      upgraded,
      watch,
      activeToday,
      paused,
      totalEligible,
      qullaAPlus,
      qullaATier,
      esCandidate,
      esWatch,
      esActiveToday,
      esPaused,
      esTotal,
      esAPlus,
      esATier,
      epTotal,
      epCandidate,
      epAPlus,
    };
  }, [assets]);

  // ── HANDLERS FOR POSITIONS & NOTES ────────────────────────────
  const handleOpenTradeModal = (asset: any) => {
    const q = getSetupForMode(asset, currentMode);
    let reasons: any = {};
    try {
      if (q?.reason) reasons = typeof q.reason === 'string' ? JSON.parse(q.reason) : q.reason;
    } catch {}
    const currentPrice = Number(q?.price ?? asset.analysis?.fundamentals?.price ?? 0);
    const suggestedStop =
      Number(q?.suggested_stop) ||
      Number(reasons?.trade_params?.suggested_stop) ||
      Number(reasons?.stop_loss_lod) ||
      Number(asset.technicals?.sma_50) ||
      Number(asset.technicals?.ema_10) ||
      Number((currentPrice * 0.95).toFixed(2));

    setOpenTradeModalAsset(asset);
    setTradeEntryPrice(currentPrice > 0 ? currentPrice.toFixed(2) : '');
    setTradeStopPrice(suggestedStop > 0 && suggestedStop < currentPrice ? suggestedStop.toFixed(2) : (currentPrice * 0.95).toFixed(2));
    setTradeShares('');
    setTradeNote('');
  };

  const handleAutoSizeShares = (targetRiskPctOfPortfolio?: number) => {
    const entry = Number(tradeEntryPrice);
    const stop = Number(tradeStopPrice);
    if (!entry || !stop || entry <= stop || totalPortfolioUsd <= 0) return;
    const riskPerShare = entry - stop;
    const targetRiskUsd =
      targetRiskPctOfPortfolio !== undefined
        ? totalPortfolioUsd * (targetRiskPctOfPortfolio / 100)
        : riskMetrics.remainingBudgetUsd;
    if (targetRiskUsd <= 0) return;
    const idealShares = Math.floor(targetRiskUsd / riskPerShare);
    if (idealShares > 0) setTradeShares(String(idealShares));
  };

  const handleSubmitNewPosition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dataUid || !openTradeModalAsset) return;
    setSubmittingTrade(true);
    try {
      const res = await openAnalysisPositionAction(dataUid, {
        symbol: openTradeModalAsset.symbol,
        entryPrice: Number(tradeEntryPrice),
        shares: Number(tradeShares),
        stopPrice: Number(tradeStopPrice),
        note: tradeNote.trim() || undefined,
      });
      if (res.success && res.position) {
        setPositions((prev) => [res.position!, ...prev]);
        setOpenTradeModalAsset(null);
      }
    } finally {
      setSubmittingTrade(false);
    }
  };

  const handleSaveStopUpdate = async (positionId: string, newStopVal?: number) => {
    if (!dataUid) return;
    const val = newStopVal !== undefined ? newStopVal : Number(editingStopValue);
    if (isNaN(val) || val < 0) return;
    const res = await updatePositionStopAction(dataUid, { positionId, newStopPrice: val });
    if (res.success && res.position) {
      setPositions((prev) => prev.map((p) => (p.id === positionId ? res.position! : p)));
      setEditingStopPosId(null);
    }
  };

  const handleSubmitPartialSell = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dataUid || !partialSellPos) return;
    setSubmittingTrade(true);
    try {
      const res = await recordPartialSellAction(dataUid, {
        positionId: partialSellPos.id,
        sharesToSell: Number(sellSharesInput),
        sellPrice: Number(sellPriceInput),
        note: sellNoteInput.trim() || undefined,
      });
      if (res.success && res.position) {
        setPositions((prev) => prev.map((p) => (p.id === partialSellPos.id ? res.position! : p)));
        setPartialSellPos(null);
      }
    } finally {
      setSubmittingTrade(false);
    }
  };

  const handleSubmitStopHit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dataUid || !stopHitPos) return;
    setSubmittingTrade(true);
    try {
      const res = await triggerStopHitAction(dataUid, {
        positionId: stopHitPos.id,
        stopExecPrice: Number(stopHitPriceInput),
      });
      if (res.success && res.position) {
        setPositions((prev) => prev.map((p) => (p.id === stopHitPos.id ? res.position! : p)));
        setStopHitPos(null);
      }
    } finally {
      setSubmittingTrade(false);
    }
  };

  const handleDeletePosition = async (positionId: string) => {
    if (!dataUid) return;
    const res = await deleteAnalysisPositionAction(dataUid, positionId);
    if (res.success) {
      setPositions((prev) => prev.filter((p) => p.id !== positionId));
    }
  };

  const handleAddNote = async (symbol: string) => {
    if (!user?.uid) return;
    const text = (noteInputBySym[symbol] || '').trim();
    if (!text) return;
    setSubmittingNoteSym(symbol);
    try {
      const res = await addStockNoteAction({
        symbol,
        text,
        authorUid: user.uid,
        authorName: userDisplayName,
      });
      if (res.success && res.notes) {
        setAssets((prev) =>
          prev.map((a) => (a.symbol === symbol ? { ...a, notes: res.notes } : a))
        );
        setNoteInputBySym((prev) => ({ ...prev, [symbol]: '' }));
      }
    } finally {
      setSubmittingNoteSym(null);
    }
  };

  const handleDeleteNote = async (symbol: string, noteId: string) => {
    if (!user?.uid) return;
    const res = await deleteStockNoteAction({
      symbol,
      noteId,
      requesterUid: user.uid,
    });
    if (res.success && res.notes) {
      setAssets((prev) =>
        prev.map((a) => (a.symbol === symbol ? { ...a, notes: res.notes } : a))
      );
    }
  };

  const handleCopyTicker = (symbol: string, key: string) => {
    if (!symbol) return;
    navigator.clipboard.writeText(symbol);
    setCopiedLabel(key);
    setTimeout(() => setCopiedLabel(null), 1500);
  };

  // Needle rotation for CNN-style semi-circle gauge (-90deg to +90deg)
  const clampedGaugePct = Math.min(115, Math.max(0, riskMetrics.budgetUsedPct));
  const needleAngleDeg = -90 + (Math.min(100, clampedGaugePct) / 100) * 180;

  return (
    <div className="space-y-4">
      {/* ── 1. TOP RISK INDEX BAR (CNN FEAR & GREED STYLE) ── */}
      <div className="bg-base-200/70 backdrop-blur-md rounded-2xl border border-base-300 p-4 shadow-sm">
        <div className="flex flex-col lg:flex-row items-center justify-between gap-4">
          {/* Left: CNN Style Semi-Circular Gauge + Status */}
          <div className="flex items-center gap-4">
            <div className="relative w-32 h-18 shrink-0 flex items-end justify-center overflow-hidden">
              <svg viewBox="0 0 120 68" className="w-full h-full">
                {/* 4 Color Arc Segments */}
                {/* Safe Zone: 0-40% */}
                <path
                  d="M 12 58 A 48 48 0 0 1 45.2 12.4"
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="10"
                  strokeLinecap="round"
                  opacity="0.85"
                />
                {/* Moderate: 40-75% */}
                <path
                  d="M 48.5 11.5 A 48 48 0 0 1 93.9 24.1"
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth="10"
                  opacity="0.85"
                />
                {/* High: 75-100% */}
                <path
                  d="M 96.2 26.8 A 48 48 0 0 1 108 58"
                  fill="none"
                  stroke="#ef4444"
                  strokeWidth="10"
                  strokeLinecap="round"
                  opacity="0.85"
                />
                {/* Needle */}
                <g transform={`translate(60, 58) rotate(${needleAngleDeg})`}>
                  <line x1="0" y1="0" x2="0" y2="-38" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
                  <circle cx="0" cy="0" r="4.5" fill="currentColor" />
                </g>
              </svg>
            </div>

            <div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider opacity-60 flex items-center gap-1">
                  <FiShield className="w-3.5 h-3.5 text-primary" /> Portfolio Risk Index
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${riskMetrics.zoneBg}`}>
                  {riskMetrics.zoneLabel}
                </span>
              </div>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className={`text-2xl font-black font-mono ${riskMetrics.zoneColor}`}>
                  {riskMetrics.portfolioRiskPct.toFixed(2)}%
                </span>
                <span className="text-xs opacity-60">
                  of portfolio at stop ({riskMetrics.budgetUsedPct.toFixed(0)}% of {riskLimitPct}% budget used)
                </span>
              </div>
            </div>
          </div>

          {/* Center: Risk Limit Selector (Strictly 1% to 10%) */}
          <div className="flex flex-wrap items-center gap-2 bg-base-100/80 px-3 py-2 rounded-xl border border-base-300">
            <span className="text-xs font-bold opacity-70 mr-1">Max Allowed Risk:</span>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => handleRiskLimitChange(pct)}
                  disabled={savingRisk}
                  className={`w-7 h-7 rounded-lg text-xs font-bold font-mono transition-all cursor-pointer ${
                    riskLimitPct === pct
                      ? 'bg-primary text-primary-content shadow-sm scale-105'
                      : 'bg-base-200 hover:bg-base-300 opacity-70 hover:opacity-100'
                  }`}
                  title={`Allow risking up to ${pct}% of total portfolio value`}
                >
                  {pct}%
                </button>
              ))}
            </div>
          </div>

          {/* Right: Live Equity & Dollar Risk Breakdown */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full lg:w-auto text-xs">
            <div className="bg-base-100/80 px-3 py-1.5 rounded-xl border border-base-300">
              <div className="text-[10px] uppercase opacity-50 font-bold">Total Account</div>
              <div className="font-mono font-bold text-sm">
                {loadingUserData ? '...' : formatUsd(totalPortfolioUsd)}
              </div>
            </div>
            <div className="bg-base-100/80 px-3 py-1.5 rounded-xl border border-base-300">
              <div className="text-[10px] uppercase opacity-50 font-bold">Max Risk ({riskLimitPct}%)</div>
              <div className="font-mono font-bold text-sm text-primary">
                {formatUsd(riskMetrics.maxBudgetUsd)}
              </div>
            </div>
            <div className="bg-base-100/80 px-3 py-1.5 rounded-xl border border-base-300">
              <div className="text-[10px] uppercase opacity-50 font-bold">Open Risk at Stop</div>
              <div className={`font-mono font-bold text-sm ${riskMetrics.zoneColor}`}>
                {formatUsd(riskMetrics.totalOpenRiskUsd)}
              </div>
            </div>
            <div className="bg-base-100/80 px-3 py-1.5 rounded-xl border border-base-300">
              <div className="text-[10px] uppercase opacity-50 font-bold">Remaining Budget</div>
              <div className="font-mono font-bold text-sm text-success">
                {formatUsd(riskMetrics.remainingBudgetUsd)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── 2. VIEW TABS (STATUS vs ACTIVE vs EARLY SURF vs DROPPED vs MY TRADES) ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-base-200 p-1 rounded-xl border border-base-300">
          <button
            type="button"
            onClick={() => setActiveTab('status')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'status'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'opacity-70 hover:opacity-100'
            }`}
          >
            <span className="text-sm leading-none">🚦</span>
            <span>Status</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('active')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'active'
                ? 'bg-primary text-primary-content shadow-sm'
                : 'opacity-70 hover:opacity-100'
            }`}
          >
            <FiTrendingUp className="w-3.5 h-3.5" />
            <span>Qullamaggie Setups ({counts.totalEligible})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('episodic_pivot')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'episodic_pivot'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'opacity-70 hover:opacity-100'
            }`}
          >
            <span className="text-sm leading-none">💥</span>
            <span>Episodic Pivots ({counts.epTotal})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('dropped')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'dropped'
                ? 'bg-warning text-warning-content shadow-sm'
                : 'opacity-70 hover:opacity-100'
            }`}
          >
            <FiClock className="w-3.5 h-3.5" />
            <span>Closed / Dropped (Last 2 Weeks: {initialDropped.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('trades')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'trades'
                ? 'bg-secondary text-secondary-content shadow-sm'
                : 'opacity-70 hover:opacity-100'
            }`}
          >
            <FiDollarSign className="w-3.5 h-3.5" />
            <span>My Swing Trades ({riskMetrics.openPositionsCount} Open / {positions.length} Total)</span>
          </button>
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════
          TAB 0: MARKET STATUS, BREADTH & OPTIONS COCKPIT
         ════════════════════════════════════════════════════════════════ */}
      {activeTab === 'status' && (
        <MarketStatusTab
          initialStatus={initialMarketStatus}
          initialCrypto={initialCrypto}
          assets={assets}
          subTab={statusSubTab}
          onSubTabChange={setStatusSubTab}
          onNavigateTab={(t) => setActiveTab(t)}
          onSelectSector={(sel) => {
            setSelectedSectorFilter(sel);
            setActiveTab('active');
          }}
        />
      )}

      {/* ════════════════════════════════════════════════════════════════
          TAB 1, 2 & 3: QULLAMAGGIE, EARLY SURF & EPISODIC PIVOT SETUPS
         ════════════════════════════════════════════════════════════════ */}
      {(activeTab === 'active' || activeTab === 'early_surf' || activeTab === 'episodic_pivot') && (
        <>
          {/* ── FILTER & SORT CONTROL BAR ── */}
          <div className="bg-base-200/60 backdrop-blur-md rounded-2xl border border-base-300 p-3.5 shadow-sm space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
              {/* Search Box */}
              <div className="relative flex-1 max-w-md">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-base-content/50">
                  <FiSearch className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search symbol or sector (e.g. PLTR, NVDA, Technology)..."
                  className="input input-sm input-bordered w-full pl-9 pr-8 bg-base-100 font-medium text-xs focus:border-primary rounded-xl"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-base-content/40 hover:text-base-content"
                  >
                    <FiX className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Quick Filter Pills */}
              <div className="flex flex-wrap items-center gap-2">
                {!isEarlySurfTab && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setQullaFilter((prev) =>
                          prev === 'conviction_a_plus' ? 'all' : 'conviction_a_plus'
                        )
                      }
                      className={`btn btn-xs rounded-lg gap-1 font-bold ${
                        qullaFilter === 'conviction_a_plus'
                          ? 'bg-amber-500 text-black border-amber-400 shadow-sm'
                          : 'bg-amber-500/15 text-amber-300 border border-amber-500/35 hover:bg-amber-500/25'
                      }`}
                      title="Show only elite A+ Conviction setups (85+ across Sector, ADR, VCP/Vol, Stop R:R & Catalyst)"
                    >
                      🏆 A+ Conviction ({counts.qullaAPlus})
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setQullaFilter((prev) => (prev === 'upgraded' ? 'all' : 'upgraded'))
                      }
                      className={`btn btn-xs rounded-lg gap-1 font-bold ${
                        qullaFilter === 'upgraded'
                          ? 'bg-secondary text-secondary-content border-secondary shadow-sm'
                          : 'bg-secondary/10 text-secondary border border-secondary/30 hover:bg-secondary/20'
                      }`}
                      title="Show only setups that started as Watch and upgraded to Candidate during the current wave"
                    >
                      🚀 Watch &rarr; Candidate ({counts.upgraded})
                    </button>
                  </>
                )}

                {isEarlySurfTab && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setEarlySurfFilter((prev) =>
                          prev === 'conviction_a_plus' ? 'all' : 'conviction_a_plus'
                        )
                      }
                      className={`btn btn-xs rounded-lg gap-1 font-bold ${
                        earlySurfFilter === 'conviction_a_plus'
                          ? 'bg-amber-500 text-black border-amber-400 shadow-sm'
                          : 'bg-amber-500/15 text-amber-300 border border-amber-500/35 hover:bg-amber-500/25'
                      }`}
                      title="Show only elite A+ Conviction Early Surf setups (85+ across Sector, ADR, Pinch/Pocket, Stop R:R & Surf)"
                    >
                      🏆 A+ Conviction ({counts.esAPlus})
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setEarlySurfFilter((prev) => (prev === 'candidate' ? 'all' : 'candidate'))
                      }
                      className={`btn btn-xs rounded-lg gap-1 font-bold ${
                        earlySurfFilter === 'candidate'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/20'
                      }`}
                    >
                      🌊 Candidate Only ({counts.esCandidate})
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setOnlyMyOpenTrades((v) => !v)}
                  className={`btn btn-xs rounded-lg gap-1 ${
                    onlyMyOpenTrades ? 'btn-primary' : 'btn-ghost border border-base-300'
                  }`}
                >
                  📌 My Open Positions ({riskMetrics.openPositionsCount})
                </button>

                <span className="text-xs font-mono opacity-60">
                  {filteredAssets.length} / {isEarlySurfTab ? counts.esTotal : counts.totalEligible} setups
                </span>

                {isFiltered && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="btn btn-ghost btn-xs gap-1 text-error hover:bg-error/10"
                  >
                    <FiRotateCcw className="w-3 h-3" /> Reset
                  </button>
                )}
              </div>
            </div>

            {/* Bottom Filter Row */}
            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-base-300/60">
              {/* Setup Filter */}
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider opacity-60 flex items-center gap-1">
                  {isEarlySurfTab ? (
                    <span className="text-xs">🌊</span>
                  ) : (
                    <FiTrendingUp className="w-3 h-3 text-success" />
                  )}
                  {isEarlySurfTab ? 'Surf Setup:' : 'Setup:'}
                </span>
                {!isEarlySurfTab ? (
                  <select
                    value={qullaFilter}
                    onChange={(e) => setQullaFilter(e.target.value as any)}
                    className="select select-xs select-bordered rounded-lg bg-base-100 font-medium text-xs"
                  >
                    <option value="all">All Setups ({counts.totalEligible})</option>
                    <option value="conviction_a_plus">🏆 A+ Conviction Tier ({counts.qullaAPlus})</option>
                    <option value="conviction_a">🔥 A Tier &amp; Above ({counts.qullaATier})</option>
                    <option value="candidate">🟢 Candidate Only ({counts.candidate})</option>
                    <option value="upgraded">🚀 Watch &rarr; Candidate Upgraded ({counts.upgraded})</option>
                    <option value="watch">🟡 Watch Only ({counts.watch})</option>
                    <option value="active_only">⚡ Continuing Today ({counts.activeToday})</option>
                    <option value="paused_only">⏸️ Paused / Grace 1-5d ({counts.paused})</option>
                    <option value="score_90">⭐ Score 90+</option>
                    <option value="score_80">🔥 Score 80+</option>
                    <option value="score_70">Score 70+</option>
                  </select>
                ) : (
                  <select
                    value={earlySurfFilter}
                    onChange={(e) => setEarlySurfFilter(e.target.value as any)}
                    className="select select-xs select-bordered rounded-lg bg-base-100 font-medium text-xs"
                  >
                    <option value="all">All Early Surfs ({counts.esTotal})</option>
                    <option value="conviction_a_plus">🏆 A+ Conviction Tier ({counts.esAPlus})</option>
                    <option value="conviction_a">🔥 A Tier &amp; Above ({counts.esATier})</option>
                    <option value="candidate">🟢 Candidate Only ({counts.esCandidate})</option>
                    <option value="watch">🟡 Watch Only ({counts.esWatch})</option>
                    <option value="active_only">⚡ Active Today ({counts.esActiveToday})</option>
                    <option value="paused_only">⏸️ Paused ({counts.esPaused})</option>
                    <option value="score_90">⭐ Score 90+</option>
                    <option value="score_80">🔥 Score 80+</option>
                    <option value="score_70">Score 70+</option>
                  </select>
                )}
              </div>

              {/* Fundamentals Filter (Wheel:Pass Removed!) */}
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider opacity-60 flex items-center gap-1">
                  <FiActivity className="w-3 h-3 text-info" /> Fund:
                </span>
                <select
                  value={fundFilter}
                  onChange={(e) => setFundFilter(e.target.value as any)}
                  className="select select-xs select-bordered rounded-lg bg-base-100 font-medium text-xs"
                >
                  <option value="all">All Scores</option>
                  <option value="score_70">Fund Score 70+</option>
                  <option value="score_60">Fund Score 60+</option>
                  <option value="score_50">Fund Score 50+</option>
                  <option value="score_40">Fund Score 40+</option>
                </select>
              </div>

              {/* Sort Dropdown */}
              <div className="flex items-center gap-1.5 ml-auto">
                <span className="text-[11px] font-bold uppercase tracking-wider opacity-60 flex items-center gap-1">
                  <FiFilter className="w-3 h-3" /> Sort:
                </span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as any)}
                  className="select select-xs select-bordered rounded-lg bg-base-100 font-medium text-xs"
                >
                  <option value="newest_wave">🆕 Newest Analyses First (Top &rarr; Oldest)</option>
                  <option value="conviction_desc">🏆 Conviction Rank (A+ &rarr; C)</option>
                  <option value="oldest_wave">⏳ Longest Running Waves First</option>
                  <option value="qulla_score_desc">Setup Score (High &rarr; Low)</option>
                  <option value="fund_score_desc">Fund Score (High &rarr; Low)</option>
                  <option value="perf_1d_desc">1D Return (High &rarr; Low)</option>
                  <option value="perf_1w_desc">1W Return (High &rarr; Low)</option>
                  <option value="symbol_asc">Symbol (A &rarr; Z)</option>
                </select>
                <button
                  type="button"
                  onClick={() => setExpandAllCards((v) => !v)}
                  className={`btn btn-xs rounded-lg font-bold ${
                    expandAllCards ? 'btn-primary' : 'btn-ghost border border-base-300'
                  }`}
                  title="Toggle compact 2-row cards vs full technical/fundamental breakdown"
                >
                  {expandAllCards ? 'Compact All ▴' : 'Expand All ▾'}
                </button>
              </div>
            </div>

            {/* Active Sector Filter Banner (from Sector Rotation or Hot Sectors) */}
            {selectedSectorFilter && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-primary/15 border border-primary/35 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-primary">
                    🔥 Filtered by Sector: {selectedSectorFilter.label}
                  </span>
                  <span className="font-mono opacity-75">({filteredAssets.length} matching setups)</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setStatusSubTab('sectors');
                      setActiveTab('status');
                    }}
                    className="btn btn-xs btn-ghost border border-primary/30 text-primary"
                  >
                    ← Back to Sector Rotation
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedSectorFilter(null)}
                    className="btn btn-xs btn-error btn-outline"
                  >
                    ✕ Clear Sector
                  </button>
                </div>
              </div>
            )}

            {/* Hot Sectors Quick-Filter Pill Strip */}
            {topTabSectors.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-base-300/60">
                <span className="text-[10px] font-extrabold uppercase tracking-wider opacity-55 mr-1">
                  🔥 Hot Sectors:
                </span>
                {topTabSectors.map(([secName, cnt]) => {
                  const isActiveSec =
                    selectedSectorFilter?.label.toLowerCase() === secName.toLowerCase();
                  return (
                    <button
                      key={secName}
                      type="button"
                      onClick={() =>
                        setSelectedSectorFilter(
                          isActiveSec ? null : { label: secName, keywords: [secName.toLowerCase()] }
                        )
                      }
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                        isActiveSec
                          ? 'bg-primary text-primary-content border-primary shadow-sm'
                          : 'bg-base-100/80 hover:bg-base-300 border-base-300 opacity-85 hover:opacity-100'
                      }`}
                    >
                      {secName} <span className="opacity-65 font-mono">({cnt})</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* ── TODAY'S TOP 3 A+ CONVICTION TRIGGER SPOTLIGHT BANNER ── */}
          {topConvictionPicks.length > 0 && (
            <div className="bg-base-200/50 rounded-2xl border border-amber-500/30 p-3.5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-base leading-none">🏆</span>
                  <div>
                    <h3 className="text-xs sm:text-sm font-black uppercase tracking-wider text-amber-300">
                      Today&apos;s Top {topConvictionPicks.length} Trigger Candidates — 5-Pillar Conviction Ranker
                    </h3>
                    <p className="text-[11px] opacity-65">
                      Ranked across 1. Sector Leadership (20) • 2. ADR% Volatility (20) • 3. Tightness &amp; Vol Dry-Up (25) • 4. Stop R:R Distance (20) • 5. Catalyst &amp; RS (15)
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSortBy((prev) => (prev === 'conviction_desc' ? 'newest_wave' : 'conviction_desc'))}
                  className={`btn btn-xs rounded-lg font-bold ${
                    sortBy === 'conviction_desc'
                      ? 'bg-amber-500 text-black'
                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/35 hover:bg-amber-500/25'
                  }`}
                >
                  {sortBy === 'conviction_desc' ? 'Sorted by Conviction ✓' : 'Sort List by Conviction Rank'}
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                {topConvictionPicks.map(({ asset: pickAsset, setup: pickSetup, conviction: pickConv }, idx) => {
                  const cStyle = getConvictionStyle(pickConv.tier);
                  const pickPrice = Number(pickSetup?.price || 0);
                  const pickStop = Number(pickConv.suggested_stop || pickSetup?.suggested_stop || 0);
                  const pickRiskPct = Number(pickConv.risk_pct || pickSetup?.risk_pct || 0);
                  const bd = pickConv.breakdown;
                  const rankMedal = idx === 0 ? '🥇 #1 PICK' : idx === 1 ? '🥈 #2 PICK' : '🥉 #3 PICK';

                  return (
                    <div
                      key={`top-pick-${pickAsset.symbol}`}
                      className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 ${cStyle.card}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                              {rankMedal}
                            </span>
                            <span className="text-lg font-black tracking-tight">{pickAsset.symbol}</span>
                            <span className="font-mono font-bold text-sm opacity-90">
                              ${pickPrice > 0 ? pickPrice.toFixed(2) : '—'}
                            </span>
                          </div>
                          <div className="text-[11px] opacity-65 mt-0.5 truncate">
                            {pickConv.sector || 'Unknown Sector'}
                            {pickConv.sector_rank ? ` (Sector Rank #${pickConv.sector_rank}/${pickConv.total_sectors})` : ''}
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1">
                          <span className={`px-2 py-0.5 rounded-lg text-[11px] font-black border ${cStyle.badge}`}>
                            {cStyle.icon} {pickConv.tier} • {pickConv.score}/100
                          </span>
                          <span className="text-[10px] font-mono opacity-65 uppercase">
                            {pickSetup?.status}: {pickSetup?.score}
                          </span>
                        </div>
                      </div>

                      {/* 5-Pillar Mini Score Strip */}
                      {bd && (
                        <div className="grid grid-cols-5 gap-1 text-[10px] font-mono bg-base-200/70 rounded-lg p-1.5 border border-base-300">
                          <div className="text-center">
                            <div className="opacity-50 text-[9px]">SECTOR</div>
                            <div className="font-bold text-emerald-400">{bd.sector_pts}/20</div>
                          </div>
                          <div className="text-center">
                            <div className="opacity-50 text-[9px]">ADR%</div>
                            <div className="font-bold text-cyan-400">{bd.adr_pts}/20</div>
                          </div>
                          <div className="text-center">
                            <div className="opacity-50 text-[9px]">VCP/VOL</div>
                            <div className="font-bold text-amber-300">{bd.tightness_vol_pts}/25</div>
                          </div>
                          <div className="text-center">
                            <div className="opacity-50 text-[9px]">STOP R:R</div>
                            <div className="font-bold text-emerald-400">{bd.risk_reward_pts}/20</div>
                          </div>
                          <div className="text-center">
                            <div className="opacity-50 text-[9px]">RS/CAT</div>
                            <div className="font-bold text-indigo-300">{bd.catalyst_rs_pts}/15</div>
                          </div>
                        </div>
                      )}

                      {/* Conviction Tags */}
                      {Array.isArray(pickConv.tags) && pickConv.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {pickConv.tags.map((t: string, i: number) => (
                            <span
                              key={i}
                              className="px-1.5 py-0.5 rounded bg-base-200 border border-base-300 text-[10px] font-semibold"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-base-300/60 text-[11px]">
                        <div className="font-mono">
                          Stop: <strong className="text-error">{pickStop > 0 ? `$${pickStop.toFixed(2)}` : '—'}</strong>{' '}
                          {pickRiskPct > 0 && (
                            <span className="text-emerald-400 font-bold">(-{pickRiskPct.toFixed(1)}%)</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOpenTradeModal(pickAsset)}
                          className="btn btn-xs bg-amber-500 hover:bg-amber-400 text-black border-none font-bold rounded-lg gap-1"
                        >
                          <FiPlus className="w-3 h-3" />
                          <span>Size &amp; Trade</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ── COMPACT HIGH-DENSITY STOCK ROWS ── */}
          <div className="flex flex-col gap-3">
            {filteredAssets.map((asset) => {
              const currentSetup = getSetupForMode(asset, currentMode);
              const qullamaggie = asset.analysis?.qullamaggie;
              const earlySurf = asset.analysis?.early_surf;
              const epSetup = asset.analysis?.episodic_pivot;
              const fundamentals = asset.analysis?.fundamentals;
              if (!currentSetup && !fundamentals) return null;

              const conv = getSetupConviction(asset, currentMode);
              const convStyle = getConvictionStyle(conv.tier);

              const isCandidate = currentSetup?.status === 'candidate';
              const isUpgraded = !isEarlySurfTab && !isEpTab && isAssetUpgraded(qullamaggie);
              const upgradeDate = qullamaggie?.upgrade_date || null;
              const isPaused = currentSetup?.lifecycle_status === 'paused';
              const pausedDays = Number(currentSetup?.paused_days) || 0;
              const maxPauseDays = Number(currentSetup?.max_pause_days) || 3;
              const waveStartDate =
                currentSetup?.wave_start_date ||
                (Array.isArray(currentSetup?.history) && currentSetup.history.length > 0
                  ? currentSetup.history[currentSetup.history.length - 1].date
                  : null);
              const waveActiveDays = Number(currentSetup?.wave_active_days || currentSetup?.history?.length || 1);
              const isBrandNew = !isPaused && waveActiveDays === 1;

              const perf = asset.analysis?.performance || currentSetup?.performance || {};
              const price = Number(currentSetup?.price ?? fundamentals?.price ?? 0);

              let qReasons: any = {};
              try {
                if (qullamaggie?.reason) {
                  qReasons = typeof qullamaggie.reason === 'string' ? JSON.parse(qullamaggie.reason) : qullamaggie.reason;
                }
              } catch {}

              let esReasons: any = {};
              try {
                if (earlySurf?.reason) {
                  esReasons = typeof earlySurf.reason === 'string' ? JSON.parse(earlySurf.reason) : earlySurf.reason;
                }
              } catch {}

              let fReasons: any = {};
              try {
                if (fundamentals?.reason) {
                  fReasons = typeof fundamentals.reason === 'string' ? JSON.parse(fundamentals.reason) : fundamentals.reason;
                }
              } catch {}

              const effectiveSector =
                conv.sector && conv.sector !== 'Unknown'
                  ? conv.sector
                  : currentSetup?.sector ||
                    asset.analysis?.sector ||
                    (fReasons.sector && fReasons.sector !== 'N/A' ? fReasons.sector : 'N/A');

              const sectorLiveEtf = (() => {
                const etfs: any[] = Array.isArray(initialMarketStatus?.sector_etfs) ? initialMarketStatus.sector_etfs : [];
                if (!etfs.length || !effectiveSector || effectiveSector === 'N/A' || effectiveSector === 'Unknown') return null;
                const s = String(effectiveSector).toLowerCase();
                const rules: { etf: string; kw: string[] }[] = [
                  { etf: 'XBI', kw: ['biotech'] },
                  { etf: 'SMH', kw: ['semiconductor'] },
                  { etf: 'XLK', kw: ['software', 'computer', 'electronic', 'electrical compo', 'technology', 'office/business'] },
                  { etf: 'XLC', kw: ['internet', 'media', 'telecom', 'advertis', 'entertainment', 'comm. serv', 'communication'] },
                  { etf: 'XLV', kw: ['pharma', 'healthcare', 'medical'] },
                  { etf: 'XLE', kw: ['oil&gas', 'oil & gas', 'energy', 'pipeline', 'coal'] },
                  { etf: 'XLRE', kw: ['reit', 'real estate'] },
                  { etf: 'XLU', kw: ['electric', 'utilities', 'water', 'gas'] },
                  { etf: 'XLF', kw: ['bank', 'finan', 'insurance', 'investment comp', 'private equity', 'savings'] },
                  { etf: 'XLB', kw: ['chemical', 'mining', 'iron/steel', 'steel', 'forest product', 'packaging', 'material'] },
                  { etf: 'XLI', kw: ['aerospace', 'defense', 'engineering', 'machinery', 'building', 'commercial serv', 'environmental', 'metal fabric', 'manufactur', 'transport', 'airline', 'trucking', 'industrial', 'distribution/wholesale'] },
                  { etf: 'XLP', kw: ['food', 'beverage', 'household', 'cosmetic', 'agricult', 'staple', 'defensive'] },
                  { etf: 'XLY', kw: ['retail', 'auto ', 'home furnish', 'home build', 'leisure', 'lodging', 'apparel', 'textile', 'discret', 'cyclical'] },
                ];
                const match = rules.find((r) => r.kw.some((k) => s.includes(k)));
                if (!match) return null;
                return etfs.find((e: any) => String(e?.symbol || '').toUpperCase() === match.etf) || null;
              })();

              const sectorEtfBadgeClass = (() => {
                if (!sectorLiveEtf) return 'bg-base-200/80 border-base-300';
                const lt = String(sectorLiveEtf.light || '').toLowerCase();
                const st = String(sectorLiveEtf.trend_state || '').toUpperCase();
                if (lt === 'red' || st === 'WEAK' || st === 'LAGGING') {
                  return 'bg-rose-500/15 border-rose-500/40 text-rose-400';
                }
                if (lt === 'green' || st === 'LEADING') {
                  return 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400';
                }
                if (lt === 'cyan' || st === 'RECOVERING' || st === 'IMPROVING') {
                  return 'bg-cyan-500/15 border-cyan-500/40 text-cyan-400';
                }
                return 'bg-amber-500/15 border-amber-500/40 text-amber-400';
              })();

              const sectorEtfSuffix = sectorLiveEtf
                ? ` • ${sectorLiveEtf.symbol} ${String(sectorLiveEtf.trend_state || sectorLiveEtf.light || '').toUpperCase()}`
                : '';

              const upDownRatio = Number(fReasons.up_down_vol_ratio) || 1.0;
              const isAccelerating = fReasons.is_accelerating;
              const symbolOpenPositions = openPositionsBySymbol.get(asset.symbol) || [];
              const stockNotes: PublicStockNote[] = Array.isArray(asset.notes) ? asset.notes : [];

              return (
                <div
                  key={asset.symbol}
                  className={`bg-base-100 rounded-xl border transition-all shadow-sm p-3.5 md:p-4 space-y-2.5 ${
                    symbolOpenPositions.length > 0
                      ? 'border-primary/50 ring-1 ring-primary/20'
                      : isPaused
                        ? 'border-base-300/80 opacity-90'
                        : conv.tier === 'A+'
                          ? 'border-amber-500/45 ring-1 ring-amber-500/15 hover:border-amber-400/70'
                          : isCandidate
                            ? 'border-success/35 hover:border-success/60'
                            : 'border-base-300 hover:border-primary/30'
                  }`}
                >
                  {/* ── ROW 1: TOP HEADER STRIP (SYMBOL, PRICE, 1D/1W/1M, WAVE STATUS & ACTIONS) ── */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-base-200">
                    {/* Left: Ticker, Price, Performance & Wave Start */}
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="flex items-center gap-1.5">
                        <h2 className="text-xl md:text-2xl font-black tracking-tight">{asset.symbol}</h2>
                        <button
                          type="button"
                          onClick={() => handleCopyTicker(asset.symbol, `active_${asset.symbol}`)}
                          className="p-1 rounded-md hover:bg-base-200 text-base-content/50 hover:text-base-content transition-colors cursor-pointer"
                          title={`Copy ${asset.symbol}`}
                        >
                          {copiedLabel === `active_${asset.symbol}` ? (
                            <FiCheck className="w-3.5 h-3.5 text-success" />
                          ) : (
                            <FiCopy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {price > 0 && (
                          <span className="text-base md:text-lg font-mono font-bold text-base-content/90 ml-0.5">
                            ${price.toFixed(2)}
                          </span>
                        )}
                      </div>

                      {/* 1D, 1W, 1M Performance Pills */}
                      <div className="flex items-center gap-1">
                        {formatPctBadge(perf.d1, '1D')}
                        {formatPctBadge(perf.w1, '1W')}
                        {formatPctBadge(perf.m1, '1M')}
                      </div>

                      {/* Wave Start Date & Active/Paused Status */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isBrandNew && (
                          <span className="px-2 py-0.5 rounded-md bg-primary text-primary-content font-black text-[10px] uppercase tracking-wider animate-pulse">
                            ✨ NEW TODAY
                          </span>
                        )}
                        {isUpgraded && (
                          <span
                            className="px-2 py-0.5 rounded-md bg-secondary/20 border border-secondary/40 text-secondary font-black text-[11px] flex items-center gap-1"
                            title={
                              upgradeDate
                                ? `Started as Watch on ${formatShortDate(waveStartDate)} and upgraded to Candidate on ${formatShortDate(upgradeDate)}`
                                : 'Started as Watch and upgraded to Candidate during this wave'
                            }
                          >
                            🚀 Watch &rarr; Candidate
                            {upgradeDate ? ` (${formatShortDate(upgradeDate)})` : ''}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-md bg-base-200 border border-base-300 text-[11px] font-mono font-semibold">
                          Wave Started: <strong>{formatShortDate(waveStartDate)}</strong> ({waveActiveDays}d)
                        </span>

                        {isPaused ? (
                          <span
                            className="px-2 py-0.5 rounded-md bg-warning/15 border border-warning/35 text-warning text-[11px] font-bold flex items-center gap-1"
                            title={`Score did not qualify today. In ${maxPauseDays}-day grace period (${pausedDays}/${maxPauseDays} business days elapsed). Dropped immediately if EMA10/EMA20/SMA50 breaks.`}
                          >
                            <FiPauseCircle className="w-3 h-3" />
                            Paused ({pausedDays}/{maxPauseDays}d)
                          </span>
                        ) : (
                          <>
                            <span className="px-2 py-0.5 rounded-md bg-success/15 border border-success/30 text-success text-[11px] font-bold">
                              ● Active
                            </span>
                            {currentSetup?.reclaimed_from_pause && Number(currentSetup?.reclaimed_pause_days) > 0 && (
                              <span
                                className="px-2 py-0.5 rounded-md bg-info/15 border border-info/35 text-info text-[11px] font-bold"
                                title={`Returned to active after ${currentSetup.reclaimed_pause_days} paused business day(s). Shakeout recovery signal.`}
                              >
                                🔄 Reclaimed ({currentSetup.reclaimed_pause_days}d pause)
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Right: Conviction Tier Badge, Setup Score Badges & Quick Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2">
                      {conv.score > 0 && (
                        <span
                          className={`px-2.5 py-1 rounded-lg text-xs font-black uppercase tracking-wider border ${convStyle.badge}`}
                          title={
                            conv.breakdown
                              ? `5-Pillar Conviction: Sector ${conv.breakdown.sector_pts}/20 • ADR ${conv.breakdown.adr_pts}/20 • VCP/Vol ${conv.breakdown.tightness_vol_pts}/25 • Stop R:R ${conv.breakdown.risk_reward_pts}/20 • RS/Catalyst ${conv.breakdown.catalyst_rs_pts}/15`
                              : `Conviction Score: ${conv.score}/100 (${conv.tier})`
                          }
                        >
                          {convStyle.icon} {convStyle.label}: {conv.score}
                        </span>
                      )}

                      {isEarlySurfTab && earlySurf && (
                        <span
                          className={`px-2.5 py-1 rounded-lg text-xs font-black uppercase tracking-wider border ${
                            isCandidate
                              ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                              : 'bg-warning/15 border-warning/35 text-warning'
                          }`}
                        >
                          🌊 SURF: {earlySurf.score}
                        </span>
                      )}

                      {!isEarlySurfTab && qullamaggie && (
                        <span
                          className={`px-2.5 py-1 rounded-lg text-xs font-black uppercase tracking-wider border ${
                            isCandidate
                              ? 'bg-success/15 border-success/35 text-success'
                              : 'bg-warning/15 border-warning/35 text-warning'
                          }`}
                        >
                          {qullamaggie.status}: {qullamaggie.score}
                        </span>
                      )}

                      {fundamentals && (
                        <span className="px-2.5 py-1 rounded-lg text-xs font-black uppercase tracking-wider bg-info/15 border border-info/30 text-info">
                          FUND: {fundamentals.score}
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => handleOpenTradeModal(asset)}
                        className={`btn btn-xs rounded-lg gap-1 font-bold ${
                          isEarlySurfTab ? 'bg-emerald-600 hover:bg-emerald-500 text-white' : 'btn-primary'
                        }`}
                      >
                        <FiPlus className="w-3.5 h-3.5" />
                        <span>Open Trade</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setOpenNoteBoxSym((prev) => (prev === asset.symbol ? null : asset.symbol))
                        }
                        className={`btn btn-xs rounded-lg gap-1 ${
                          stockNotes.length > 0 ? 'btn-secondary btn-outline' : 'btn-ghost border border-base-300'
                        }`}
                      >
                        <FiMessageSquare className="w-3 h-3" />
                        <span>Note {stockNotes.length > 0 ? `(${stockNotes.length})` : ''}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleCardExpand(asset.symbol)}
                        className={`btn btn-xs rounded-lg font-bold ${
                          expandAllCards || expandedCards[asset.symbol]
                            ? 'btn-neutral'
                            : 'btn-ghost border border-base-300'
                        }`}
                      >
                        {expandAllCards || expandedCards[asset.symbol] ? 'Hide ▴' : 'Details ▾'}
                      </button>
                    </div>
                  </div>

                  {/* ── COMPACT TAGS & STOP SUMMARY ROW (ALWAYS VISIBLE) ── */}
                  {Array.isArray(conv.tags) && conv.tags.length > 0 && !(expandAllCards || expandedCards[asset.symbol]) && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      {conv.tags.slice(0, 5).map((tag: string, tIdx: number) => (
                        <span
                          key={tIdx}
                          className={`px-1.5 py-0.5 rounded border font-semibold ${
                            tIdx === 0 && sectorLiveEtf ? sectorEtfBadgeClass : 'bg-base-200/80 border-base-300'
                          }`}
                        >
                          {tIdx === 0 && sectorEtfSuffix ? `${tag}${sectorEtfSuffix}` : tag}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* ── EXPANDED DETAILS (5-PILLAR + TECHNICAL + FUNDAMENTAL) ── */}
                  {(expandAllCards || expandedCards[asset.symbol]) && (
                    <>
                  {/* ── 5-PILLAR CONVICTION BREAKDOWN STRIP ── */}
                  {conv.breakdown && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-base-200/60 border border-base-300/80 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2 font-mono">
                        <span className={`font-black ${conv.tier === 'A+' ? 'text-amber-300' : conv.tier === 'A' ? 'text-emerald-400' : 'opacity-80'}`}>
                          {convStyle.icon} 5-Pillar Conviction ({conv.score}/100):
                        </span>
                        <span>
                          Sector: <b>{conv.breakdown.sector_pts}</b>/{conv.breakdown.sector_max || 15}
                        </span>
                        <span className="opacity-35">•</span>
                        <span>
                          ADR: <b>{conv.breakdown.adr_pts}</b>/{conv.breakdown.adr_max || 15}
                        </span>
                        <span className="opacity-35">•</span>
                        <span>
                          VCP/Vol: <b>{conv.breakdown.tightness_vol_pts}</b>/{conv.breakdown.tightness_vol_max || 25}
                        </span>
                        <span className="opacity-35">•</span>
                        <span>
                          Stop R:R: <b>{conv.breakdown.risk_reward_pts}</b>/{conv.breakdown.risk_reward_max || 20}
                        </span>
                        <span className="opacity-35">•</span>
                        <span>
                          RS/Cat: <b>{conv.breakdown.catalyst_rs_pts}</b>/{conv.breakdown.catalyst_rs_max || 25}
                        </span>
                      </div>

                      {Array.isArray(conv.tags) && conv.tags.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          {conv.tags.map((tag: string, tIdx: number) => (
                            <span
                              key={tIdx}
                              className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                                tIdx === 0 && sectorLiveEtf ? sectorEtfBadgeClass : 'bg-base-100 border-base-300'
                              }`}
                            >
                              {tIdx === 0 && sectorEtfSuffix ? `${tag}${sectorEtfSuffix}` : tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* ── ROW 2: COMPACT VERTICAL/STACKED METRICS LISTS (NO EMPTY SPACE) ── */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 text-xs">
                    {/* Early Surf Setup Breakdown */}
                    {isEarlySurfTab && earlySurf && (
                      <div className="bg-emerald-500/[0.04] rounded-lg border border-emerald-500/25 p-2.5 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold uppercase opacity-75 border-b border-emerald-500/20 pb-1">
                          <span className="text-emerald-400 font-black flex items-center gap-1">
                            <span>🌊</span> Early Surf Breakdown
                          </span>
                          {esReasons.breakdown && (
                            <span className="font-mono text-emerald-400">
                              SMA50: <b>{esReasons.breakdown.sma50_pinch || 0}</b> • Surf: <b>{esReasons.breakdown.ema_surf || 0}</b> • Vol: <b>{esReasons.breakdown.volume_pocket || 0}</b> • RSI: <b>{esReasons.breakdown.rsi_sweetspot || 0}</b> • Coil: <b>{esReasons.breakdown.coiling || 0}</b>
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 text-[11px]">
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">SMA50 Dist:</span>
                            <span className="font-mono font-bold text-emerald-400">
                              {esReasons.metrics?.ext_sma50_pct !== undefined ? `${esReasons.metrics.ext_sma50_pct > 0 ? '+' : ''}${esReasons.metrics.ext_sma50_pct}%` : '—'}
                            </span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">Surf Lead:</span>
                            <span className="font-bold">{esReasons.metrics?.ema10_gt_20_days ?? '—'} / 10d</span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">Pocket Pivots:</span>
                            <span className="font-bold text-success">{esReasons.metrics?.pocket_pivots_10d ?? 0} {Number(esReasons.metrics?.pocket_pivots_10d) > 0 ? '🔥' : ''}</span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">Vol Dry Days:</span>
                            <span className="font-mono font-semibold">{esReasons.metrics?.dryup_days_10d ?? 0} / 10d</span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">RSI (14):</span>
                            <span className="font-mono font-semibold">{esReasons.metrics?.rsi ?? '—'}</span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">Coiling / ADR:</span>
                            <span className="font-mono">{esReasons.metrics?.range_3d_to_adr ? `${esReasons.metrics.range_3d_to_adr}x` : '—'}</span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">Stop Ref:</span>
                            <span
                              className="font-mono text-error font-semibold"
                              title={
                                esReasons.trade_params?.stop_basis === '2x_atr14_eod'
                                  ? '2.0x ATR(14) End-of-Day close stop (move to breakeven at +8%)'
                                  : undefined
                              }
                            >
                              ${esReasons.trade_params?.suggested_stop?.toFixed(2) ?? earlySurf.suggested_stop?.toFixed(2) ?? '—'}
                              {esReasons.trade_params?.stop_basis === '2x_atr14_eod' && (
                                <span className="ml-1 text-[10px] opacity-75 font-normal">(2x ATR EOD)</span>
                              )}
                            </span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">Risk %:</span>
                            <span className="font-mono font-bold text-emerald-400">
                              -{esReasons.trade_params?.risk_pct ?? earlySurf.risk_pct ?? '—'}%
                            </span>
                          </div>
                          <div className="col-span-2 sm:col-span-4 flex flex-wrap items-center gap-2 font-mono text-[10px] opacity-75 pt-0.5 border-t border-emerald-500/15">
                            <span>EMA10: ${asset.technicals?.ema_10?.toFixed(2) ?? '—'}</span>
                            <span>•</span>
                            <span>EMA20: ${asset.technicals?.ema_20?.toFixed(2) ?? '—'}</span>
                            <span>•</span>
                            <span>SMA50: ${asset.technicals?.sma_50?.toFixed(2) ?? '—'}</span>
                            <span>•</span>
                            <span>ADR: {esReasons.metrics?.adr20 ? `${esReasons.metrics.adr20}%` : '—'}</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Episodic Pivot (Post-EP) Setup Breakdown */}
                    {isEpTab && epSetup && (() => {
                      let epReasons: any = {};
                      try {
                        if (epSetup?.reason) {
                          epReasons = typeof epSetup.reason === 'string' ? JSON.parse(epSetup.reason) : epSetup.reason;
                        }
                      } catch {}
                      const m = epReasons.metrics || {};
                      const tp = epReasons.trade_params || {};
                      return (
                        <div className="bg-amber-500/[0.05] rounded-lg border border-amber-500/30 p-2.5 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold uppercase opacity-85 border-b border-amber-500/20 pb-1">
                            <span className="text-amber-400 font-black flex items-center gap-1.5">
                              <span>💥</span> Episodic Pivot (Post-EP)
                              {epReasons.is_earnings_ep && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] text-amber-300">
                                  📊 Earnings EP
                                </span>
                              )}
                            </span>
                            <span className="font-mono text-amber-300">
                              EP Day: <b>{epReasons.ep_date || '—'}</b> (D+{epReasons.days_since_ep ?? 0})
                            </span>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 text-[11px]">
                            <div className="flex justify-between sm:justify-start sm:gap-1.5">
                              <span className="opacity-60">Gap / Move:</span>
                              <span className="font-mono font-bold text-emerald-400">
                                +{m.gap_pct ?? '—'}% / +{m.day_move_pct ?? '—'}%
                              </span>
                            </div>
                            <div className="flex justify-between sm:justify-start sm:gap-1.5">
                              <span className="opacity-60">EP RVOL:</span>
                              <span className="font-mono font-bold text-amber-300">{m.ep_rvol ?? '—'}x</span>
                            </div>
                            <div className="flex justify-between sm:justify-start sm:gap-1.5">
                              <span className="opacity-60">Prior 3M Base:</span>
                              <span className="font-mono font-semibold">
                                {m.prior_3m_ret_pct !== undefined ? `${m.prior_3m_ret_pct > 0 ? '+' : ''}${m.prior_3m_ret_pct}%` : '—'}
                              </span>
                            </div>
                            <div className="flex justify-between sm:justify-start sm:gap-1.5">
                              <span className="opacity-60">Close Pos:</span>
                              <span className="font-mono font-semibold">{m.closing_pos_pct ?? '—'}%</span>
                            </div>
                            <div className="flex justify-between sm:justify-start sm:gap-1.5">
                              <span className="opacity-60">Pivot High:</span>
                              <span className="font-mono font-semibold">${m.ep_high ?? '—'}</span>
                            </div>
                            <div className="flex justify-between sm:justify-start sm:gap-1.5">
                              <span className="opacity-60">EP Low Stop:</span>
                              <span className="font-mono text-error font-semibold">
                                ${tp.suggested_stop?.toFixed(2) ?? epSetup.suggested_stop?.toFixed(2) ?? '—'}
                              </span>
                            </div>
                            <div className="flex justify-between sm:justify-start sm:gap-1.5">
                              <span className="opacity-60">Risk %:</span>
                              <span className="font-mono font-bold text-emerald-400">
                                -{tp.risk_pct ?? epSetup.risk_pct ?? '—'}%
                              </span>
                            </div>
                            <div className="flex justify-between sm:justify-start sm:gap-1.5">
                              <span className="opacity-60">ADR 20D:</span>
                              <span className="font-mono">{m.adr20 ? `${m.adr20}%` : '—'}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Qullamaggie Compact Details List */}
                    {!isEarlySurfTab && !isEpTab && qullamaggie && (
                      <div className="bg-base-200/40 rounded-lg border border-base-300/70 p-2.5 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold uppercase opacity-75 border-b border-base-300/60 pb-1">
                          <span className="text-primary">Qullamaggie Setup Breakdown</span>
                          <span className="font-mono">
                            Trend: <b>{qReasons.trend_score || 0}</b>/30 • RS: <b>{qReasons.rs_score || 0}</b>/30 • Base: <b>{qReasons.tightness_score || 0}</b>/25 • Vol: <b>{qReasons.vol_score || 0}</b>/15
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 text-[11px]">
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">Tight Flag:</span>
                            <span className="font-bold">{qReasons.is_tight ? '✅ Yes' : '❌ No'}</span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">Vol Dry-Up:</span>
                            <span className="font-bold">{qReasons.is_dry ? '✅ Yes' : '❌ No'}</span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">RVOL:</span>
                            <span className="font-mono font-semibold">
                              {qReasons.rvol !== undefined ? `${Number(qReasons.rvol).toFixed(2)}x` : '—'}
                            </span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">Ext (EMA10):</span>
                            <span className="font-mono font-semibold">
                              {qReasons.ext_pct !== undefined ? `${(Number(qReasons.ext_pct) * 100).toFixed(1)}%` : '—'}
                            </span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">ADR (20D):</span>
                            <span className="font-mono">
                              {qReasons.adr_pct !== undefined ? `${Number(qReasons.adr_pct).toFixed(1)}%` : '—'}
                            </span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">Stop LOD:</span>
                            <span className="font-mono text-error font-semibold">
                              {qReasons.stop_loss_lod ? `$${Number(qReasons.stop_loss_lod).toFixed(2)}` : '—'}
                            </span>
                          </div>
                          <div className="col-span-2 flex flex-wrap items-center gap-2 font-mono text-[10px] opacity-75">
                            <span>EMA10: ${asset.technicals?.ema_10?.toFixed(2) ?? qReasons.ema_10 ?? '—'}</span>
                            <span>•</span>
                            <span>EMA20: ${asset.technicals?.ema_20?.toFixed(2) ?? qReasons.ema_20 ?? '—'}</span>
                            <span>•</span>
                            <span>SMA50: ${asset.technicals?.sma_50?.toFixed(2) ?? qReasons.sma_50 ?? '—'}</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Fundamentals Compact Details List (Wheel:Pass Removed!) */}
                    {fundamentals && (
                      <div className="bg-info/[0.04] rounded-lg border border-info/20 p-2.5 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold uppercase opacity-75 border-b border-info/15 pb-1">
                          <span className="text-info">
                            Fundamentals ({effectiveSector} {fReasons.market_cap_bucket ? `• ${fReasons.market_cap_bucket}` : ''})
                          </span>
                          {fReasons.breakdown && (
                            <span className="font-mono text-info">
                              Grw: <b>{fReasons.breakdown.growth || 0}</b> • Inst: <b>{fReasons.breakdown.accumulation || 0}</b> • Prf: <b>{fReasons.breakdown.profitability || 0}</b> • Bal: <b>{fReasons.breakdown.balance_sheet || 0}</b>
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1 text-[11px]">
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">MCap:</span>
                            <span className="font-mono font-semibold">
                              {fReasons.market_cap ? `$${(Number(fReasons.market_cap) / 1e9).toFixed(1)}B` : '—'}
                            </span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">P/E | PEG:</span>
                            <span className="font-mono font-semibold">
                              {fReasons.pe_ratio ? Number(fReasons.pe_ratio).toFixed(1) : '—'} |{' '}
                              {fReasons.peg_ratio ? Number(fReasons.peg_ratio).toFixed(2) : '—'}
                            </span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">Rev YoY:</span>
                            <span className="font-mono font-semibold flex items-center gap-1">
                              {fReasons.revenue_growth !== null && fReasons.revenue_growth !== undefined
                                ? `${(Number(fReasons.revenue_growth) * 100).toFixed(1)}%`
                                : '—'}
                              {isAccelerating && <span title="Accelerating Revenue Growth">🚀</span>}
                            </span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">Up/Dn Vol:</span>
                            <span
                              className={`font-mono font-semibold ${
                                upDownRatio >= 1.3 ? 'text-success' : upDownRatio < 0.85 ? 'text-error' : ''
                              }`}
                            >
                              {upDownRatio.toFixed(2)} {upDownRatio >= 1.3 ? '🔥' : ''}
                            </span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">Net / Op Margin:</span>
                            <span className="font-mono">
                              {fReasons.net_margin !== null && fReasons.net_margin !== undefined
                                ? `${(Number(fReasons.net_margin) * 100).toFixed(0)}%`
                                : '—'}{' '}
                              /{' '}
                              {fReasons.operating_margin !== null && fReasons.operating_margin !== undefined
                                ? `${(Number(fReasons.operating_margin) * 100).toFixed(0)}%`
                                : '—'}
                            </span>
                          </div>
                          <div className="flex justify-between sm:justify-start sm:gap-1.5">
                            <span className="opacity-60">Net Cash:</span>
                            <span className="font-bold">{fReasons.has_net_cash ? '✅ Positive' : '❌ Debt'}</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                    </>
                  )}

                  {/* ── ROW 3: USER'S OPEN SWING POSITION STRIP (IF OPEN) ── */}
                  {symbolOpenPositions.map((pos) => {
                    const currentP = Number(pos.live_price) > 0 ? Number(pos.live_price) : price > 0 ? price : pos.entry_price;
                    const unrealizedUsd = (currentP - pos.entry_price) * pos.remaining_shares;
                    const unrealizedPct =
                      pos.entry_price > 0 ? ((currentP - pos.entry_price) / pos.entry_price) * 100 : 0;
                    const openRiskUsd = Math.max(0, (pos.entry_price - pos.stop_price) * pos.remaining_shares);
                    const isFreeRoll = pos.stop_price >= pos.entry_price;

                    return (
                      <div
                        key={pos.id}
                        className="bg-primary/10 border border-primary/30 rounded-xl p-3 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="px-2 py-0.5 rounded bg-primary text-primary-content font-black text-[10px] uppercase tracking-wider">
                              📌 OPEN POSITION
                            </span>
                            <span
                              className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 font-bold text-[10px]"
                              title={
                                pos.live_updated_at
                                  ? `Guardian active (60s US hours). Last live price: $${currentP.toFixed(2)}`
                                  : 'Guardian watches this position every 60s during US market hours and alerts your Private Telegram.'
                              }
                            >
                              🛡️ Guardian 60s
                            </span>
                            {pos.breakeven_armed && (
                              <span
                                className="px-2 py-0.5 rounded bg-info/15 border border-info/35 text-info font-bold text-[10px]"
                                title="Hit +8% target — Guardian will alert if price returns to your entry price."
                              >
                                🛡️ BE Armed
                              </span>
                            )}
                            <span className="font-mono font-bold">
                              {pos.remaining_shares} / {pos.initial_shares} Shares @ ${pos.entry_price.toFixed(2)}
                            </span>
                            <span
                              className={`font-mono font-bold ${
                                unrealizedUsd >= 0 ? 'text-success' : 'text-error'
                              }`}
                            >
                              Unrealized: {unrealizedUsd >= 0 ? '+' : ''}
                              {formatUsd(unrealizedUsd)} ({unrealizedPct >= 0 ? '+' : ''}
                              {unrealizedPct.toFixed(2)}%)
                            </span>
                            {pos.realized_pnl_usd !== 0 && (
                              <span
                                className={`font-mono font-semibold ${
                                  pos.realized_pnl_usd >= 0 ? 'text-emerald-400' : 'text-error'
                                }`}
                              >
                                • Realized: {pos.realized_pnl_usd >= 0 ? '+' : ''}
                                {formatUsd(pos.realized_pnl_usd)}
                              </span>
                            )}
                          </div>

                          {/* Stop & Risk Info + Action Buttons */}
                          <div className="flex flex-wrap items-center gap-2">
                            {editingStopPosId === pos.id ? (
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={editingStopValue}
                                  onChange={(e) => setEditingStopValue(e.target.value)}
                                  className="input input-xs input-bordered w-24 font-mono"
                                  placeholder="New Stop $"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSaveStopUpdate(pos.id)}
                                  className="btn btn-xs btn-success"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveStopUpdate(pos.id, pos.entry_price)}
                                  className="btn btn-xs btn-outline"
                                  title="Move stop to entry price (Breakeven Free Roll)"
                                >
                                  Breakeven
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingStopPosId(null)}
                                  className="btn btn-xs btn-ghost"
                                >
                                  ✕
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5 bg-base-100/80 px-2.5 py-1 rounded-lg border border-base-300">
                                <span className="opacity-70">Stop:</span>
                                <span className="font-mono font-bold text-error">${pos.stop_price.toFixed(2)}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingStopPosId(pos.id);
                                    setEditingStopValue(pos.stop_price.toFixed(2));
                                  }}
                                  className="opacity-60 hover:opacity-100 text-primary cursor-pointer"
                                  title="Update Stop Loss"
                                >
                                  <FiEdit2 className="w-3 h-3" />
                                </button>
                                <span className="opacity-40">|</span>
                                {isFreeRoll ? (
                                  <span className="text-success font-bold text-[11px]">🟢 $0 Risk (Free Roll)</span>
                                ) : (
                                  <span className="font-mono text-warning font-semibold">
                                    Risk: {formatUsd(openRiskUsd)}
                                  </span>
                                )}
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setPartialSellPos(pos);
                                setSellSharesInput('');
                                setSellPriceInput(currentP.toFixed(2));
                                setSellNoteInput('');
                              }}
                              className="btn btn-xs btn-success rounded-lg font-bold"
                            >
                              💰 Sell Partial
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setStopHitPos(pos);
                                setStopHitPriceInput(pos.stop_price.toFixed(2));
                              }}
                              className="btn btn-xs btn-error rounded-lg font-bold"
                            >
                              🛑 Stop Hit
                            </button>
                          </div>
                        </div>

                        {/* Transactions History Pills */}
                        {pos.transactions && pos.transactions.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-primary/20 text-[11px] font-mono">
                            <span className="opacity-60 font-sans font-semibold">Transactions:</span>
                            {pos.transactions.map((tx) => (
                              <span
                                key={tx.id}
                                className={`px-2 py-0.5 rounded border ${
                                  tx.type === 'BUY'
                                    ? 'bg-base-100 border-base-300'
                                    : tx.type === 'PARTIAL_SELL'
                                      ? 'bg-success/15 border-success/30 text-success'
                                      : tx.type === 'STOP_HIT'
                                        ? 'bg-error/15 border-error/30 text-error'
                                        : 'bg-base-200 border-base-300 opacity-75'
                                }`}
                              >
                                {tx.type === 'BUY' && `BUY ${tx.shares} @ $${Number(tx.price).toFixed(2)} (${formatShortDate(tx.date)})`}
                                {tx.type === 'PARTIAL_SELL' &&
                                  `SOLD ${tx.shares} @ $${Number(tx.price).toFixed(2)} (${tx.pnl_pct && tx.pnl_pct >= 0 ? '+' : ''}${tx.pnl_pct}% / ${tx.pnl_usd && tx.pnl_usd >= 0 ? '+' : ''}$${tx.pnl_usd})`}
                                {tx.type === 'STOP_UPDATE' && `STOP → $${Number(tx.price).toFixed(2)}`}
                                {tx.type === 'STOP_HIT' && `STOP HIT ${tx.shares} @ $${Number(tx.price).toFixed(2)}`}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* ── ROW 4: PUBLIC COMMUNITY STOCK NOTES ── */}
                  {(stockNotes.length > 0 || openNoteBoxSym === asset.symbol) && (
                    <div className="bg-base-200/50 rounded-xl border border-base-300/80 p-2.5 space-y-2 text-xs">
                      {stockNotes.length > 0 && (
                        <div className="space-y-1">
                          {stockNotes.map((n) => (
                            <div
                              key={n.id}
                              className="flex items-start justify-between gap-2 bg-base-100/80 px-2.5 py-1.5 rounded-lg border border-base-300/60"
                            >
                              <div className="flex flex-wrap items-baseline gap-1.5">
                                <span className="text-[11px] font-bold text-primary">@{n.authorName}</span>
                                <span className="text-[10px] opacity-45 font-mono">
                                  ({formatShortDate(n.createdAt)})
                                </span>
                                <span className="text-base-content/90">{n.text}</span>
                              </div>
                              {user?.uid === n.authorUid && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteNote(asset.symbol, n.id)}
                                  className="text-base-content/40 hover:text-error transition-colors shrink-0 cursor-pointer"
                                  title="Delete note"
                                >
                                  <FiTrash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {openNoteBoxSym === asset.symbol && (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={noteInputBySym[asset.symbol] || ''}
                            onChange={(e) =>
                              setNoteInputBySym((prev) => ({ ...prev, [asset.symbol]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddNote(asset.symbol);
                              }
                            }}
                            placeholder={`Add a public note for ${asset.symbol} (visible to all users as @${userDisplayName})...`}
                            className="input input-xs input-bordered flex-1 bg-base-100"
                          />
                          <button
                            type="button"
                            disabled={submittingNoteSym === asset.symbol}
                            onClick={() => handleAddNote(asset.symbol)}
                            className="btn btn-xs btn-primary"
                          >
                            Post Note
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {filteredAssets.length === 0 && (
            <div className="alert bg-base-200 border border-base-300 shadow-sm p-6 rounded-2xl flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="text-2xl">🔍</span>
                <div>
                  <h3 className="font-bold text-sm">No Matching Setups Found</h3>
                  <p className="text-xs opacity-70">
                    No setups matched your active filters. Try resetting filters to view all candidates.
                  </p>
                </div>
              </div>
              {isFiltered && (
                <button type="button" onClick={resetFilters} className="btn btn-primary btn-xs rounded-lg">
                  Reset Filters
                </button>
              )}
            </div>
          )}
        </>
      )}

      {/* ════════════════════════════════════════════════════════════════
          TAB 2: DROPPED / CLOSED ANALYSES (LAST 14 DAYS — WATCHLIST CLEANUP)
         ════════════════════════════════════════════════════════════════ */}
      {activeTab === 'dropped' && (
        <div className="bg-base-100 rounded-2xl border border-base-300 p-4 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base-200 pb-3">
            <div>
              <h3 className="font-black text-base flex items-center gap-2">
                <FiClock className="text-warning" />
                <span>Closed / Dropped Setups — Last 2 Weeks ({initialDropped.length} Symbols)</span>
              </h3>
              <p className="text-xs opacity-65">
                Setups that failed to qualify for more than 3 business days or broke their MA trend (EMA10/EMA20/SMA50). Listed here for 14 days so you can easily remove them from your TradingView watchlists.
              </p>
            </div>
          </div>

          {initialDropped.length === 0 ? (
            <div className="py-12 text-center opacity-60 text-sm">
              No dropped setups in the last 14 days.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table table-sm w-full">
                <thead>
                  <tr className="text-[11px] uppercase opacity-60">
                    <th>Symbol</th>
                    <th>Sector</th>
                    <th>Wave Window</th>
                    <th>Dropped Date</th>
                    <th>Peak Status / Score</th>
                    <th className="text-right">Latest Price</th>
                    <th className="text-right">1D / 1W / 1M</th>
                  </tr>
                </thead>
                <tbody className="text-xs">
                  {initialDropped.map((item) => (
                    <tr key={item.symbol} className="hover:bg-base-200/50">
                      <td className="font-black text-sm">
                        <div className="inline-flex items-center gap-1.5">
                          <span>{item.symbol}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyTicker(item.symbol, `drop-${item.symbol}`)}
                            className={`p-1 rounded-md transition-colors cursor-pointer ${
                              copiedLabel === `drop-${item.symbol}`
                                ? 'bg-success/20 text-success'
                                : 'bg-base-200/80 hover:bg-base-300 text-base-content/60 hover:text-base-content'
                            }`}
                            title={`Copy ${item.symbol}`}
                          >
                            {copiedLabel === `drop-${item.symbol}` ? <FiCheck className="w-3 h-3" /> : <FiCopy className="w-3 h-3" />}
                          </button>
                        </div>
                      </td>
                      <td className="opacity-70">{item.sector || '—'}</td>
                      <td className="font-mono">
                        {formatShortDate(item.wave_start_date)} &rarr; {formatShortDate(item.wave_last_date)} ({item.wave_active_days}d)
                      </td>
                      <td>
                        <span className="px-2 py-0.5 rounded bg-error/15 text-error font-mono font-semibold text-[11px]">
                          Dropped {formatShortDate(item.dropped_date)} ({item.days_since_dropped}d ago)
                        </span>
                      </td>
                      <td>
                        <span
                          className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                            item.peak_status === 'candidate'
                              ? 'bg-success/15 text-success'
                              : 'bg-warning/15 text-warning'
                          }`}
                        >
                          {item.peak_status} (Max {item.max_score})
                        </span>
                      </td>
                      <td className="text-right font-mono font-bold">
                        {item.price ? `$${Number(item.price).toFixed(2)}` : '—'}
                      </td>
                      <td className="text-right space-x-1">
                        {formatPctBadge(item.performance?.d1, '1D')}
                        {formatPctBadge(item.performance?.w1, '1W')}
                        {formatPctBadge(item.performance?.m1, '1M')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          TAB 3: MY SWING TRADES LOG (OPEN & CLOSED)
         ════════════════════════════════════════════════════════════════ */}
      {activeTab === 'trades' && (
        <div className="bg-base-100 rounded-2xl border border-base-300 p-4 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base-200 pb-3">
            <div>
              <h3 className="font-black text-base">My Swing Positions &amp; Execution Log</h3>
              <p className="text-xs opacity-65">
                Track all active, partially sold, and stopped-out swing trades initiated from Analysis setups.
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono">
              <span className="px-2.5 py-1 rounded-lg bg-base-200">
                Unrealized P&amp;L:{' '}
                <strong className={riskMetrics.totalUnrealizedPnlUsd >= 0 ? 'text-success' : 'text-error'}>
                  {riskMetrics.totalUnrealizedPnlUsd >= 0 ? '+' : ''}
                  {formatUsd(riskMetrics.totalUnrealizedPnlUsd)}
                </strong>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-base-200">
                Realized P&amp;L:{' '}
                <strong className={riskMetrics.totalRealizedPnlUsd >= 0 ? 'text-success' : 'text-error'}>
                  {riskMetrics.totalRealizedPnlUsd >= 0 ? '+' : ''}
                  {formatUsd(riskMetrics.totalRealizedPnlUsd)}
                </strong>
              </span>
            </div>
          </div>

          {positions.length === 0 ? (
            <div className="py-12 text-center opacity-60 text-sm">
              You have not logged any swing positions yet. Click &ldquo;+ Open Trade&rdquo; on any stock setup to start tracking.
            </div>
          ) : (
            <div className="space-y-3">
              {positions.map((pos) => {
                const curPrice = latestPriceBySymbol.get(pos.symbol) ?? pos.entry_price;
                const isOpen = pos.status === 'OPEN' && pos.remaining_shares > 0;
                const unrealizedUsd = isOpen ? (curPrice - pos.entry_price) * pos.remaining_shares : 0;
                const openRiskUsd = isOpen ? Math.max(0, (pos.entry_price - pos.stop_price) * pos.remaining_shares) : 0;

                return (
                  <div
                    key={pos.id}
                    className={`rounded-xl border p-3.5 space-y-2 text-xs ${
                      isOpen
                        ? 'bg-primary/5 border-primary/30'
                        : pos.status === 'CLOSED_WIN'
                          ? 'bg-success/5 border-success/25'
                          : 'bg-error/5 border-error/25'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="inline-flex items-center gap-1.5">
                          <span className="text-base font-black">{pos.symbol}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyTicker(pos.symbol, `pos-${pos.id}`)}
                            className={`p-1 rounded-md transition-colors cursor-pointer ${
                              copiedLabel === `pos-${pos.id}`
                                ? 'bg-success/20 text-success'
                                : 'bg-base-200/80 hover:bg-base-300 text-base-content/60 hover:text-base-content'
                            }`}
                            title={`Copy ${pos.symbol}`}
                          >
                            {copiedLabel === `pos-${pos.id}` ? <FiCheck className="w-3 h-3" /> : <FiCopy className="w-3 h-3" />}
                          </button>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded font-bold text-[10px] uppercase ${
                            isOpen
                              ? 'bg-primary text-primary-content'
                              : pos.status === 'CLOSED_WIN'
                                ? 'bg-success/20 text-success'
                                : 'bg-error/20 text-error'
                          }`}
                        >
                          {pos.status}
                        </span>
                        <span className="font-mono">
                          Entry: <b>${pos.entry_price.toFixed(2)}</b> • Shares: <b>{pos.remaining_shares} / {pos.initial_shares}</b> • Stop: <b className="text-error">${pos.stop_price.toFixed(2)}</b>
                        </span>
                        {isOpen && (
                          <span className="font-mono text-warning">
                            Open Risk: <b>{formatUsd(openRiskUsd)}</b>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {isOpen && (
                          <span className={`font-mono font-bold ${unrealizedUsd >= 0 ? 'text-success' : 'text-error'}`}>
                            Unrealized: {unrealizedUsd >= 0 ? '+' : ''}{formatUsd(unrealizedUsd)}
                          </span>
                        )}
                        <span className={`font-mono font-bold ${pos.realized_pnl_usd >= 0 ? 'text-emerald-400' : 'text-error'}`}>
                          Realized: {pos.realized_pnl_usd >= 0 ? '+' : ''}{formatUsd(pos.realized_pnl_usd)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeletePosition(pos.id)}
                          className="btn btn-ghost btn-xs text-error"
                          title="Delete position record"
                        >
                          <FiTrash2 />
                        </button>
                      </div>
                    </div>

                    {pos.transactions && pos.transactions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1 border-t border-base-300/60 font-mono text-[11px]">
                        {pos.transactions.map((tx) => (
                          <span key={tx.id} className="px-2 py-0.5 rounded bg-base-200 border border-base-300">
                            {tx.type}: {tx.shares} sh @ ${Number(tx.price).toFixed(2)} ({formatShortDate(tx.date)})
                            {tx.pnl_usd !== undefined ? ` [${tx.pnl_usd >= 0 ? '+' : ''}$${tx.pnl_usd}]` : ''}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          MODAL 1: OPEN NEW SWING TRADE (WITH AUTO POSITION SIZER)
         ════════════════════════════════════════════════════════════════ */}
      {openTradeModalAsset && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-base-100 border border-base-300 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-base-200 pb-3">
              <div>
                <h3 className="font-black text-lg">Open Swing Trade — {openTradeModalAsset.symbol}</h3>
                <p className="text-xs opacity-60">
                  Position risk is automatically tracked in your Portfolio Risk Index.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpenTradeModalAsset(null)}
                className="btn btn-ghost btn-xs btn-circle"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitNewPosition} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1 opacity-75">Entry Price ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={tradeEntryPrice}
                    onChange={(e) => setTradeEntryPrice(e.target.value)}
                    className="input input-sm input-bordered w-full font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1 opacity-75 text-error">Stop Loss Price ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={tradeStopPrice}
                    onChange={(e) => setTradeStopPrice(e.target.value)}
                    className="input input-sm input-bordered w-full font-mono border-error/40"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold opacity-75">Quantity (Shares)</label>
                  {totalPortfolioUsd > 0 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleAutoSizeShares(0.5)}
                        className="px-1.5 py-0.5 rounded bg-base-200 hover:bg-base-300 font-mono text-[10px] cursor-pointer"
                        title="Auto-calculate shares to risk 0.5% of total portfolio"
                      >
                        Size 0.5% Risk
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAutoSizeShares(1.0)}
                        className="px-1.5 py-0.5 rounded bg-base-200 hover:bg-base-300 font-mono text-[10px] cursor-pointer"
                        title="Auto-calculate shares to risk 1.0% of total portfolio"
                      >
                        Size 1% Risk
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAutoSizeShares()}
                        className="px-1.5 py-0.5 rounded bg-primary/20 text-primary font-mono text-[10px] cursor-pointer"
                        title="Auto-calculate shares for remaining risk budget"
                      >
                        Max Remaining
                      </button>
                    </div>
                  )}
                </div>
                <input
                  type="number"
                  step="any"
                  required
                  value={tradeShares}
                  onChange={(e) => setTradeShares(e.target.value)}
                  placeholder="e.g. 25"
                  className="input input-sm input-bordered w-full font-mono"
                />
              </div>

              {/* Live Risk Preview Box */}
              {(() => {
                const entry = Number(tradeEntryPrice) || 0;
                const stop = Number(tradeStopPrice) || 0;
                const sh = Number(tradeShares) || 0;
                const riskPerShare = Math.max(0, entry - stop);
                const tradeRiskUsd = riskPerShare * sh;
                const tradeCostUsd = entry * sh;
                const stopDistPct = entry > 0 ? ((entry - stop) / entry) * 100 : 0;
                const tradePortfolioRiskPct = totalPortfolioUsd > 0 ? (tradeRiskUsd / totalPortfolioUsd) * 100 : 0;
                const projectedTotalRiskUsd = riskMetrics.totalOpenRiskUsd + tradeRiskUsd;
                const projectedPortfolioRiskPct = totalPortfolioUsd > 0 ? (projectedTotalRiskUsd / totalPortfolioUsd) * 100 : 0;
                const isOverRiskLimit = riskMetrics.maxBudgetUsd > 0 && projectedTotalRiskUsd > riskMetrics.maxBudgetUsd;
                const excessRiskUsd = Math.max(0, projectedTotalRiskUsd - riskMetrics.maxBudgetUsd);

                return (
                  <div className="bg-base-200/80 rounded-xl p-3 border border-base-300 space-y-1.5 font-mono text-[11px]">
                    <div className="flex justify-between">
                      <span className="opacity-65">Position Size (Notional):</span>
                      <span className="font-bold">{formatUsd(tradeCostUsd)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="opacity-65">Stop Distance:</span>
                      <span className="text-error font-bold">
                        -${riskPerShare.toFixed(2)} / sh (-{stopDistPct.toFixed(2)}%)
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-base-300 pt-1">
                      <span className="opacity-80 font-sans font-bold">Total Dollar Risk at Stop:</span>
                      <span className="text-warning font-black">
                        {formatUsd(tradeRiskUsd)} ({tradePortfolioRiskPct.toFixed(2)}% of Portfolio)
                      </span>
                    </div>
                    <div className="flex justify-between text-[10px] opacity-75">
                      <span>Projected Total Open Risk:</span>
                      <span className={isOverRiskLimit ? 'text-error font-bold' : 'text-emerald-400 font-bold'}>
                        {formatUsd(projectedTotalRiskUsd)} / {formatUsd(riskMetrics.maxBudgetUsd)} ({projectedPortfolioRiskPct.toFixed(2)}% vs {riskLimitPct}% Limit)
                      </span>
                    </div>
                    {isOverRiskLimit && (
                      <div className="mt-1.5 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-error/15 border border-error/40 text-error font-sans font-bold text-[11px]">
                        <FiAlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          Risk Limit Exceeded! This trade puts your total open risk {formatUsd(excessRiskUsd)} (+{(projectedPortfolioRiskPct - riskLimitPct).toFixed(2)}%) over your {riskLimitPct}% max risk budget.
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div>
                <label className="block font-bold mb-1 opacity-75">Trade Note (Optional)</label>
                <input
                  type="text"
                  value={tradeNote}
                  onChange={(e) => setTradeNote(e.target.value)}
                  placeholder="e.g. VCP breakout on 10 EMA bounce"
                  className="input input-sm input-bordered w-full"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setOpenTradeModalAsset(null)}
                  className="btn btn-sm btn-ghost"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingTrade}
                  className="btn btn-sm btn-primary font-bold"
                >
                  {submittingTrade ? 'Saving...' : 'Open Position'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          MODAL 2: PARTIAL SELL / PROFIT TAKING
         ════════════════════════════════════════════════════════════════ */}
      {partialSellPos && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-base-100 border border-base-300 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-base-200 pb-3">
              <div>
                <h3 className="font-black text-lg">Record Partial Sell — {partialSellPos.symbol}</h3>
                <p className="text-xs opacity-60">
                  Remaining Shares: <b>{partialSellPos.remaining_shares}</b> (Entry: ${partialSellPos.entry_price.toFixed(2)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPartialSellPos(null)}
                className="btn btn-ghost btn-xs btn-circle"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitPartialSell} className="space-y-3 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold opacity-75">Shares to Sell</label>
                  <div className="flex items-center gap-1">
                    {[0.25, 0.33, 0.5, 1].map((fraction) => (
                      <button
                        key={fraction}
                        type="button"
                        onClick={() => {
                          const calc =
                            fraction === 1
                              ? partialSellPos.remaining_shares
                              : Math.max(1, Math.round(partialSellPos.remaining_shares * fraction));
                          setSellSharesInput(String(calc));
                        }}
                        className="px-1.5 py-0.5 rounded bg-base-200 hover:bg-base-300 font-mono text-[10px] cursor-pointer"
                      >
                        {fraction === 1 ? '100% (All)' : `${Math.round(fraction * 100)}%`}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="number"
                  step="any"
                  max={partialSellPos.remaining_shares}
                  required
                  value={sellSharesInput}
                  onChange={(e) => setSellSharesInput(e.target.value)}
                  className="input input-sm input-bordered w-full font-mono"
                />
              </div>

              <div>
                <label className="block font-bold mb-1 opacity-75">Sell Execution Price ($)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={sellPriceInput}
                  onChange={(e) => setSellPriceInput(e.target.value)}
                  className="input input-sm input-bordered w-full font-mono"
                />
              </div>

              {(() => {
                const sh = Number(sellSharesInput) || 0;
                const sp = Number(sellPriceInput) || 0;
                const pnlUsd = (sp - partialSellPos.entry_price) * sh;
                const pnlPct =
                  partialSellPos.entry_price > 0
                    ? ((sp - partialSellPos.entry_price) / partialSellPos.entry_price) * 100
                    : 0;
                return (
                  <div className="bg-base-200/80 rounded-xl p-3 border border-base-300 flex justify-between items-center font-mono text-xs">
                    <span>Realized Profit on this Leg:</span>
                    <span className={`font-black ${pnlUsd >= 0 ? 'text-success' : 'text-error'}`}>
                      {pnlUsd >= 0 ? '+' : ''}{formatUsd(pnlUsd)} ({pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(2)}%)
                    </span>
                  </div>
                );
              })()}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPartialSellPos(null)}
                  className="btn btn-sm btn-ghost"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingTrade}
                  className="btn btn-sm btn-success font-bold"
                >
                  {submittingTrade ? 'Saving...' : 'Record Sale'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          MODAL 3: STOP HIT (CLOSE REMAINING SHARES AT STOP)
         ════════════════════════════════════════════════════════════════ */}
      {stopHitPos && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-base-100 border border-error/40 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-base-200 pb-3">
              <div>
                <h3 className="font-black text-lg text-error flex items-center gap-2">
                  <span>🛑 Stop Hit — Close {stopHitPos.symbol}</span>
                </h3>
                <p className="text-xs opacity-60">
                  Closes all remaining <b>{stopHitPos.remaining_shares} shares</b> and frees up your Risk Index.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStopHitPos(null)}
                className="btn btn-ghost btn-xs btn-circle"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitStopHit} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1 opacity-75">Stop Execution Price ($)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={stopHitPriceInput}
                  onChange={(e) => setStopHitPriceInput(e.target.value)}
                  className="input input-sm input-bordered w-full font-mono border-error/40"
                />
              </div>

              {(() => {
                const sp = Number(stopHitPriceInput) || 0;
                const legPnl = (sp - stopHitPos.entry_price) * stopHitPos.remaining_shares;
                const netTotalPnl = (Number(stopHitPos.realized_pnl_usd) || 0) + legPnl;
                return (
                  <div className="bg-error/10 border border-error/25 rounded-xl p-3 space-y-1 font-mono text-xs">
                    <div className="flex justify-between">
                      <span>Stop Exit P&amp;L ({stopHitPos.remaining_shares} sh):</span>
                      <span className={legPnl >= 0 ? 'text-success font-bold' : 'text-error font-bold'}>
                        {legPnl >= 0 ? '+' : ''}{formatUsd(legPnl)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-error/20 pt-1">
                      <span className="font-sans font-bold">Total Net Trade P&amp;L (incl. partials):</span>
                      <span className={netTotalPnl >= 0 ? 'text-success font-black' : 'text-error font-black'}>
                        {netTotalPnl >= 0 ? '+' : ''}{formatUsd(netTotalPnl)}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStopHitPos(null)}
                  className="btn btn-sm btn-ghost"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingTrade}
                  className="btn btn-sm btn-error font-bold"
                >
                  {submittingTrade ? 'Closing...' : 'Confirm Stop Hit & Close'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
