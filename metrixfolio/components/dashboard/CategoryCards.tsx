'use client';

import { FC, useState, useRef, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { useCurrencyConverter } from '@/hooks/useCurrencyConverter';
import {
  FiArrowUp,
  FiArrowDown,
  FiCheck,
  FiAlertTriangle,
  FiActivity,
  FiPieChart,
  FiSun,
  FiChevronRight,
  FiShield,
  FiSliders,
  FiLayers,
} from 'react-icons/fi';
import dynamic from 'next/dynamic';
import { useAuth } from '@/context/AuthProvider';
import { updateCategoryTargetAction } from '@/actions/categories';
import { updateAssetBucketAction } from '@/actions/positions';
import { getUserPreferenceAction, saveUserPreferenceAction } from '@/actions/user';
import { Asset } from '@/types/positions';
import { PortfolioHistory } from '@/types/history';

const CategoryChart = dynamic(() => import('./charts/CategoryChart'), {
  ssr: false,
});

interface CategoryData {
  id: string;
  name: string;
  value: number;
  actual_percentage: number;
  target_percentage: number;
  color?: string;
}

interface CategoryCardsProps {
  categories: CategoryData[];
  history: PortfolioHistory[];
  assets?: Asset[];
  totalPortfolioValue?: number;
  selectedCurrency?: string;
  allocationMode?: 'classic' | 'guardrails';
  onAllocationModeChange?: (mode: 'classic' | 'guardrails') => void;
  onRefreshPortfolio?: () => void;
}

interface GuardrailConfig {
  minCorePct: number;
  maxSingleStockPct: number;
  maxSectorPct: number;
  maxLeverageRatio: number;
}

const DEFAULT_GUARDRAILS: GuardrailConfig = {
  minCorePct: 35,
  maxSingleStockPct: 20,
  maxSectorPct: 35,
  maxLeverageRatio: 1.35,
};

const KNOWN_ETFS_AND_COMMODITIES = new Set([
  'SXR8',
  'SXRV',
  '4GLD',
  'SEMI',
  'SPCX',
  'SPY',
  'QQQ',
  'IWM',
  'RSP',
  'VOO',
  'VTI',
  'GLD',
  'SLV',
  'VWCE',
  'IWDA',
]);

const computeProgressValue = (actualPct: number, targetPct: number) => {
  if (targetPct > 0) {
    if (actualPct <= 0) return 0;
    return Math.min((actualPct / targetPct) * 100, 100);
  }
  if (targetPct < 0) {
    if (actualPct >= 0) return 0;
    return Math.min((Math.abs(actualPct) / Math.abs(targetPct)) * 100, 100);
  }
  return 0;
};

export const CategoryCards: FC<CategoryCardsProps> = ({
  categories,
  history,
  assets = [],
  totalPortfolioValue = 0,
  selectedCurrency = 'USD',
  allocationMode: externalMode,
  onAllocationModeChange,
  onRefreshPortfolio,
}) => {
  const { user } = useAuth();
  const [internalMode, setInternalMode] = useState<'classic' | 'guardrails'>('classic');
  const [guardrailConfig, setGuardrailConfig] = useState<GuardrailConfig>(DEFAULT_GUARDRAILS);
  const [showGuardrailSettings, setShowGuardrailSettings] = useState(false);
  const [bucketOverrides, setBucketOverrides] = useState<Record<string, 'core' | 'satellite'>>({});
  const [updatingSymbol, setUpdatingSymbol] = useState<string | null>(null);

  const activeMode = externalMode ?? internalMode;

  const [selectedCategory, setSelectedCategory] = useState<CategoryData | null>(null);
  const [editingTarget, setEditingTarget] = useState<number>(0);
  const [isSaving, setIsSaving] = useState(false);
  const modalRef = useRef<HTMLDialogElement>(null);

  const { convert } = useCurrencyConverter();
  const ccy = selectedCurrency;

  // Load user's saved allocation mode & guardrail limits
  useEffect(() => {
    try {
      const localMode = localStorage.getItem('metrixfolio_allocation_system_mode');
      if (localMode === 'classic' || localMode === 'guardrails') {
        setInternalMode(localMode);
        onAllocationModeChange?.(localMode);
      }
      const localCaps = localStorage.getItem('metrixfolio_guardrail_config');
      if (localCaps) {
        const parsed = JSON.parse(localCaps);
        setGuardrailConfig((prev) => ({ ...prev, ...parsed }));
      }
    } catch {
      // ignore localStorage errors
    }

    if (user?.uid) {
      getUserPreferenceAction(user.uid, 'preferredAllocationSystemMode').then((val) => {
        if (val === 'classic' || val === 'guardrails') {
          setInternalMode(val);
          onAllocationModeChange?.(val);
          try {
            localStorage.setItem('metrixfolio_allocation_system_mode', val);
          } catch {}
        }
      });
      getUserPreferenceAction(user.uid, 'guardrailConfig').then((val) => {
        if (val && typeof val === 'object') {
          setGuardrailConfig((prev) => ({ ...prev, ...val }));
          try {
            localStorage.setItem('metrixfolio_guardrail_config', JSON.stringify(val));
          } catch {}
        }
      });
    }
  }, [user?.uid]);

  const handleSwitchMode = async (mode: 'classic' | 'guardrails') => {
    setInternalMode(mode);
    onAllocationModeChange?.(mode);
    try {
      localStorage.setItem('metrixfolio_allocation_system_mode', mode);
    } catch {}
    if (user?.uid) {
      await saveUserPreferenceAction(user.uid, 'preferredAllocationSystemMode', mode);
    }
  };

  const handleSaveGuardrailConfig = async (nextConfig: GuardrailConfig) => {
    setGuardrailConfig(nextConfig);
    try {
      localStorage.setItem('metrixfolio_guardrail_config', JSON.stringify(nextConfig));
    } catch {}
    if (user?.uid) {
      await saveUserPreferenceAction(user.uid, 'guardrailConfig', nextConfig);
    }
  };

  const handleToggleAssetBucket = async (
    assetId: string,
    symbol: string,
    nextBucket: 'core' | 'satellite',
  ) => {
    if (!user?.uid || updatingSymbol) return;
    setUpdatingSymbol(symbol);
    setBucketOverrides((prev) => ({ ...prev, [assetId]: nextBucket }));
    try {
      await updateAssetBucketAction(user.uid, assetId, symbol, nextBucket);
      onRefreshPortfolio?.();
    } finally {
      setUpdatingSymbol(null);
    }
  };

  const formatCcy = (val: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: ccy,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(val);
  };

  const formatNativeCcy = (val: number, nativeCurrency: string) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: nativeCurrency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(val);
  };

  const handleCardClick = (cat: CategoryData) => {
    setSelectedCategory(cat);
    setEditingTarget(cat.target_percentage);
    modalRef.current?.showModal();
  };

  const otherCategoriesSum = useMemo(() => {
    if (!selectedCategory) return 0;
    return categories
      .filter((c) => c.id !== selectedCategory.id && c.id !== 'uncategorized' && !c.id.includes('options'))
      .reduce((sum, c) => sum + (c.target_percentage || 0), 0);
  }, [selectedCategory, categories]);

  const maxAllowedTarget = 100 - otherCategoriesSum;

  const chartData = useMemo(() => {
    if (!selectedCategory || !history || history.length === 0) return [];

    return history
      .map((day) => {
        const alloc = day.allocation.find(
          (a) => a.category_id === selectedCategory.id
        );
        return {
          date: new Date(day.date).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
          }),
          value: alloc ? convert(alloc.value, 'USD', ccy) : 0,
          fullDate: day.date,
        };
      })
      .filter((d) => d.value > 0);
  }, [selectedCategory, history, convert, ccy]);

  const optionsMetrics = useMemo(() => {
    let sellAssignmentRisk = 0;
    let buyPremiumPaid = 0;

    assets.forEach((a) => {
      if (a.category_id === 'options_sell') {
        const strike = parseFloat(a.strike || '0');
        const multiplier = a.multiplier || 100;
        const contracts = Math.abs(a.amount);
        const premium = Math.abs(a.avg_cost || 0);
        const riskInAssetCurrency = (strike - premium) * multiplier * contracts;
        sellAssignmentRisk += convert(riskInAssetCurrency, a.currency || 'USD', ccy);
      } else if (a.category_id === 'options_buy') {
        const contracts = Math.abs(a.amount);
        const multiplier = a.multiplier || 100;
        const premium = Math.abs(a.avg_cost || 0);
        const costInAssetCurrency = premium * multiplier * contracts;
        buyPremiumPaid += convert(costInAssetCurrency, a.currency || 'USD', ccy);
      }
    });

    return { sellAssignmentRisk, buyPremiumPaid };
  }, [assets, convert, ccy]);

  // ── Core & Guardrails Analytics Engine ──
  const guardrailsData = useMemo(() => {
    let coreUsd = 0;
    let satelliteEquitiesUsd = 0;
    let cashUsd = 0;
    let optionsNetUsd = 0;
    let shortPutCollateralUsd = 0;
    let cashBreakdown: Record<string, number> | null = null;

    const coreHoldings: { id: string; symbol: string; name: string; valueUsd: number; pctOfGross: number }[] = [];
    const satelliteHoldings: { id: string; symbol: string; name: string; valueUsd: number; pctOfGross: number }[] = [];
    const singleStockHoldings: {
      id: string;
      symbol: string;
      name: string;
      sector: string;
      valueUsd: number;
      pctOfGross: number;
      coveredCallStrike: string | null;
      protectivePutStrike: string | null;
    }[] = [];

    // Track option overlays per symbol
    const shortCallsBySymbol = new Map<string, string>();
    const longPutsBySymbol = new Map<string, string>();
    const openShortPuts: { symbol: string; strike: string; contracts: number; collateralUsd: number }[] = [];

    for (const a of assets) {
      const isOption =
        a.type === 'OPTION' ||
        Boolean(a.strike) ||
        Boolean(a.expiry) ||
        Boolean(a.right) ||
        (typeof a.id === 'string' && a.id.includes('_OPT_'));

      if (isOption) {
        const mvUsd = a.metrics?.market_value?.USD ?? (a.market_value || 0);
        optionsNetUsd += mvUsd;

        if (a.right === 'C' && (a.amount || 0) < 0 && a.strike) {
          shortCallsBySymbol.set(a.symbol, String(a.strike));
        }
        if (a.right === 'P' && (a.amount || 0) > 0 && a.strike) {
          longPutsBySymbol.set(a.symbol, String(a.strike));
        }
        if (a.right === 'P' && (a.amount || 0) < 0 && a.strike) {
          const strikeNum = parseFloat(String(a.strike)) || 0;
          const mult = a.multiplier || 100;
          const contracts = Math.abs(a.amount || 1);
          const colUsd = strikeNum * mult * contracts;
          shortPutCollateralUsd += colUsd;
          openShortPuts.push({
            symbol: a.symbol,
            strike: String(a.strike),
            contracts,
            collateralUsd: colUsd,
          });
        }
      }
    }

    const sectorMapUsd = new Map<string, { name: string; valueUsd: number; isCoreExempt: boolean; symbols: string[] }>();

    for (const a of assets) {
      const isOption =
        a.type === 'OPTION' ||
        Boolean(a.strike) ||
        Boolean(a.expiry) ||
        Boolean(a.right) ||
        a.category_id === 'options' ||
        a.category_id === 'options_buy' ||
        a.category_id === 'options_sell' ||
        (typeof a.id === 'string' && a.id.includes('_OPT_'));

      if (isOption) continue;

      const amt = a.amount || 0;
      const price = a.current_price || 0;
      const mult = a.multiplier || 1;
      const mvUsd =
        a.metrics?.market_value?.USD ??
        (a.market_value !== undefined ? a.market_value : amt * price * mult);

      const isCash = a.type === 'CASH' || a.category_id === 'cash';
      if (isCash) {
        cashUsd += mvUsd;
        if (a.cash_breakdown && typeof a.cash_breakdown === 'object') {
          cashBreakdown = a.cash_breakdown;
        }
        continue;
      }

      if (mvUsd <= 0) continue;

      const effectiveBucket =
        bucketOverrides[a.id] ??
        (a.bucket === 'core' || a.bucket === 'satellite'
          ? a.bucket
          : a.category_id === 'defensive'
            ? 'core'
            : 'satellite');

      const isCore = effectiveBucket === 'core';
      const isEtfOrCommodity =
        KNOWN_ETFS_AND_COMMODITIES.has(a.symbol) ||
        a.sector === 'ETF' ||
        isCore;

      if (isCore) {
        coreUsd += mvUsd;
        coreHoldings.push({
          id: a.id,
          symbol: a.symbol,
          name: a.name || a.symbol,
          valueUsd: mvUsd,
          pctOfGross: 0,
        });
      } else {
        satelliteEquitiesUsd += mvUsd;
        satelliteHoldings.push({
          id: a.id,
          symbol: a.symbol,
          name: a.name || a.symbol,
          valueUsd: mvUsd,
          pctOfGross: 0,
        });
      }

      if (!isEtfOrCommodity) {
        singleStockHoldings.push({
          id: a.id,
          symbol: a.symbol,
          name: a.name || a.symbol,
          sector: a.sector && a.sector !== 'Unknown' ? a.sector : 'Equities',
          valueUsd: mvUsd,
          pctOfGross: 0,
          coveredCallStrike: shortCallsBySymbol.get(a.symbol) || null,
          protectivePutStrike: longPutsBySymbol.get(a.symbol) || null,
        });
      }

      // Sector bucket aggregation (excluding broad index/gold ETFs so true sector risk is clear)
      let secLabel = a.sector || 'Other';
      let isCoreExempt = false;
      if (a.symbol === 'SXR8' || a.symbol === 'SPY' || a.symbol === 'VOO') {
        secLabel = 'Broad Index ETFs (Core)';
        isCoreExempt = true;
      } else if (a.symbol === '4GLD' || a.symbol === 'GLD') {
        secLabel = 'Gold & Commodities (Core)';
        isCoreExempt = true;
      } else if (a.symbol === 'SXRV' || a.id?.includes('SXRV')) {
        secLabel = 'Technology';
      } else if (a.type === 'CRYPTO' || a.category_id === 'crypto') {
        secLabel = 'Crypto';
      } else if (secLabel === 'Unknown' || secLabel === 'ETF') {
        secLabel = 'Other Equities';
      }

      if (!sectorMapUsd.has(secLabel)) {
        sectorMapUsd.set(secLabel, {
          name: secLabel,
          valueUsd: 0,
          isCoreExempt,
          symbols: [],
        });
      }
      const secEntry = sectorMapUsd.get(secLabel)!;
      secEntry.valueUsd += mvUsd;
      if (!secEntry.symbols.includes(a.symbol)) {
        secEntry.symbols.push(a.symbol);
      }
    }

    const grossEquitiesUsd = coreUsd + satelliteEquitiesUsd + Math.max(0, cashUsd);
    const denom = grossEquitiesUsd > 0 ? grossEquitiesUsd : Math.max(1, totalPortfolioValue);
    const netEquityUsd = totalPortfolioValue > 0 ? totalPortfolioValue : grossEquitiesUsd + cashUsd + optionsNetUsd;
    const leverageRatio = netEquityUsd > 0 ? grossEquitiesUsd / netEquityUsd : 1.0;

    coreHoldings.forEach((h) => {
      h.pctOfGross = (h.valueUsd / denom) * 100;
    });
    coreHoldings.sort((a, b) => b.valueUsd - a.valueUsd);

    satelliteHoldings.forEach((h) => {
      h.pctOfGross = (h.valueUsd / denom) * 100;
    });
    satelliteHoldings.sort((a, b) => b.valueUsd - a.valueUsd);

    singleStockHoldings.forEach((s) => {
      s.pctOfGross = (s.valueUsd / denom) * 100;
    });
    singleStockHoldings.sort((a, b) => b.valueUsd - a.valueUsd);

    const sectors = Array.from(sectorMapUsd.values())
      .map((s) => ({
        ...s,
        pctOfGross: (s.valueUsd / denom) * 100,
      }))
      .sort((a, b) => b.valueUsd - a.valueUsd);

    const corePctOfGross = (coreUsd / denom) * 100;
    const satellitePctOfGross = (satelliteEquitiesUsd / denom) * 100;

    return {
      coreUsd,
      satelliteEquitiesUsd,
      cashUsd,
      cashBreakdown,
      optionsNetUsd,
      grossEquitiesUsd,
      netEquityUsd,
      leverageRatio,
      corePctOfGross,
      satellitePctOfGross,
      coreHoldings,
      satelliteHoldings,
      singleStockHoldings,
      sectors,
      openShortPuts,
      shortPutCollateralUsd,
    };
  }, [assets, totalPortfolioValue, bucketOverrides]);

  const sortedCategories = useMemo(() => {
    const ORDER: Record<string, number> = {
      uncategorized: 0,
      cash: 10,
      defensive: 20,
      growth: 30,
      options_sell: 40,
      options_buy: 41,
      options: 42,
      crypto: 50,
      others: 90,
    };
    return [...categories].sort((a, b) => {
      const sortA = ORDER[a.id] ?? 60;
      const sortB = ORDER[b.id] ?? 60;
      return sortA - sortB;
    });
  }, [categories]);

  return (
    <>
      <dialog ref={modalRef} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box w-11/12 max-w-3xl">
          {selectedCategory && (
            <>
              <h3
                className="text-lg font-bold"
                style={{ color: selectedCategory.color }}
              >
                {selectedCategory.name} Analysis
              </h3>

              <div className="mt-4 h-75 w-full">
                {chartData.length > 1 ? (
                  <CategoryChart chartData={chartData} color={selectedCategory.color || '#3ABFF8'} />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center opacity-50">
                    <FiPieChart className="mb-2 text-4xl" />
                    <p>Not enough history data to display chart.</p>
                  </div>
                )}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
                <div className="bg-base-200/50 backdrop-blur-sm rounded-lg p-3 border border-base-content/5">
                  <div className="opacity-60">Current Value</div>
                  <div className="text-xl font-bold">
                    {formatCcy(convert(selectedCategory.value, 'USD', ccy))}
                  </div>
                </div>
                <div className="bg-base-200/50 backdrop-blur-sm rounded-lg p-3 border border-base-content/5">
                  <div className="opacity-60">Allocation</div>
                  <div className="text-xl font-bold">
                    {selectedCategory.actual_percentage.toFixed(2)}%
                  </div>
                </div>
              </div>

              {!selectedCategory.id.includes('options') && selectedCategory.id !== 'uncategorized' && (
                <div className="mt-6 bg-base-200/50 backdrop-blur-sm rounded-lg p-4 border border-base-content/5">
                  <div className="flex justify-between items-center mb-2">
                    <span className="font-bold">Target Allocation</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        className="input input-bordered input-sm w-20 text-primary font-bold text-right"
                        value={editingTarget}
                        onChange={(e) => {
                          let val = parseInt(e.target.value);
                          if (isNaN(val)) val = 0;

                          if (val > 100) {
                            setEditingTarget(selectedCategory.target_percentage);
                          } else if (val > maxAllowedTarget) {
                            setEditingTarget(maxAllowedTarget);
                          } else {
                            setEditingTarget(val);
                          }
                        }}
                        min="0"
                        max={maxAllowedTarget}
                      />
                      <span className="font-bold text-primary">%</span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={editingTarget}
                    onChange={(e) => {
                      const val = parseInt(e.target.value);
                      if (val <= maxAllowedTarget) {
                        setEditingTarget(val);
                      } else {
                        setEditingTarget(maxAllowedTarget);
                      }
                    }}
                    className="range range-primary"
                  />
                  <div className="flex justify-between text-xs opacity-50 px-2 mt-2">
                    <span>0%</span>
                    <span>Max: {maxAllowedTarget}%</span>
                  </div>

                  <div className="mt-4 flex justify-end">
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={isSaving || editingTarget === selectedCategory.target_percentage}
                      onClick={async () => {
                        if (user) {
                          setIsSaving(true);
                          await updateCategoryTargetAction(user.uid, selectedCategory.id, editingTarget);
                          selectedCategory.target_percentage = editingTarget;
                          setIsSaving(false);
                          modalRef.current?.close();
                          window.location.reload();
                        }
                      }}
                    >
                      {isSaving ? <span className="loading loading-spinner loading-xs" /> : <FiCheck />}
                      Save Changes
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
          <div className="modal-action">
            <form method="dialog">
              <button className="btn">Close</button>
            </form>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button>close</button>
        </form>
      </dialog>

      <div className="flex flex-col gap-3">
        {/* Top Header with Per-User System Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 mb-1">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-bold flex items-center gap-2">
              {activeMode === 'guardrails' ? (
                <>
                  <FiShield className="text-emerald-400" />
                  <span>Core / Satellite &amp; Risk Guardrails</span>
                </>
              ) : (
                <>
                  <span>🏷️</span>
                  <span>Category Allocations</span>
                </>
              )}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {activeMode === 'guardrails' && (
              <button
                type="button"
                onClick={() => setShowGuardrailSettings((v) => !v)}
                className={`btn btn-xs gap-1 rounded-lg border ${
                  showGuardrailSettings
                    ? 'btn-primary'
                    : 'bg-base-200/80 border-base-content/10 text-base-content/70 hover:text-base-content'
                }`}
                title="Customize Concentration & Leverage Caps"
              >
                <FiSliders size={12} />
                <span>Caps</span>
              </button>
            )}

            {/* Mode Switcher: Classic Targets (Göker) vs Core & Guardrails (Hürkan) */}
            <div className="flex bg-base-200/90 p-1 rounded-xl border border-base-content/10 text-xs font-semibold">
              <button
                type="button"
                onClick={() => handleSwitchMode('classic')}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeMode === 'classic'
                    ? 'bg-primary text-primary-content shadow-xs'
                    : 'text-base-content/60 hover:text-base-content'
                }`}
              >
                <FiLayers size={12} />
                <span>Classic Categories</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('guardrails')}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeMode === 'guardrails'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-base-content/60 hover:text-base-content'
                }`}
              >
                <FiShield size={12} />
                <span>Core &amp; Guardrails</span>
              </button>
            </div>
          </div>
        </div>

        {/* ════════════════════════════════════════════════════════════════════════
            MODE 2: CORE / SATELLITE & CONCENTRATION GUARDRAILS (HÜRKAN'S MODE)
            ════════════════════════════════════════════════════════════════════════ */}
        {activeMode === 'guardrails' ? (
          <div className="flex flex-col gap-4">
            {/* Optional Customizable Caps Drawer */}
            {showGuardrailSettings && (
              <div className="card bg-base-200/70 border border-base-content/15 p-4 rounded-2xl animate-fade-in">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-base-content/70">
                    Customize Diversification &amp; Risk Guardrails
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSaveGuardrailConfig(DEFAULT_GUARDRAILS)}
                    className="text-xs text-primary hover:underline cursor-pointer"
                  >
                    Reset Defaults
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                  <div className="bg-base-100/60 p-3 rounded-xl border border-base-content/5">
                    <div className="flex justify-between font-bold mb-1">
                      <span>Min Core Anchor Floor</span>
                      <span className="text-sky-400 font-mono">{guardrailConfig.minCorePct}%</span>
                    </div>
                    <input
                      type="range"
                      min={15}
                      max={65}
                      step={5}
                      value={guardrailConfig.minCorePct}
                      onChange={(e) =>
                        handleSaveGuardrailConfig({
                          ...guardrailConfig,
                          minCorePct: Number(e.target.value),
                        })
                      }
                      className="range range-xs range-info"
                    />
                  </div>

                  <div className="bg-base-100/60 p-3 rounded-xl border border-base-content/5">
                    <div className="flex justify-between font-bold mb-1">
                      <span>Single-Stock Max Cap</span>
                      <span className="text-emerald-400 font-mono">{guardrailConfig.maxSingleStockPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={35}
                      step={1}
                      value={guardrailConfig.maxSingleStockPct}
                      onChange={(e) =>
                        handleSaveGuardrailConfig({
                          ...guardrailConfig,
                          maxSingleStockPct: Number(e.target.value),
                        })
                      }
                      className="range range-xs range-success"
                    />
                  </div>

                  <div className="bg-base-100/60 p-3 rounded-xl border border-base-content/5">
                    <div className="flex justify-between font-bold mb-1">
                      <span>Sector / Theme Max Cap</span>
                      <span className="text-purple-400 font-mono">{guardrailConfig.maxSectorPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={60}
                      step={5}
                      value={guardrailConfig.maxSectorPct}
                      onChange={(e) =>
                        handleSaveGuardrailConfig({
                          ...guardrailConfig,
                          maxSectorPct: Number(e.target.value),
                        })
                      }
                      className="range range-xs range-secondary"
                    />
                  </div>

                  <div className="bg-base-100/60 p-3 rounded-xl border border-base-content/5">
                    <div className="flex justify-between font-bold mb-1">
                      <span>Max Leverage Ceiling</span>
                      <span className="text-amber-400 font-mono">{guardrailConfig.maxLeverageRatio.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={1.0}
                      max={2.0}
                      step={0.05}
                      value={guardrailConfig.maxLeverageRatio}
                      onChange={(e) =>
                        handleSaveGuardrailConfig({
                          ...guardrailConfig,
                          maxLeverageRatio: Number(e.target.value),
                        })
                      }
                      className="range range-xs range-warning"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* 1. TWO-BUCKET ARCHITECTURE: CORE ANCHOR vs ACTIVE SATELLITE & WHEEL */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Bucket 1: Core Anchor */}
              <div className="card bg-base-100/60 backdrop-blur-md border border-sky-500/20 p-4 rounded-2xl shadow-sm">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-2 h-9 rounded-full bg-sky-500 shrink-0" />
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-base text-base-content">
                          🛡️ Core Anchor Bucket
                        </h3>
                        <span
                          className={`badge badge-xs font-bold py-1 px-2 ${
                            guardrailsData.corePctOfGross >= guardrailConfig.minCorePct
                              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                              : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                          }`}
                        >
                          {guardrailsData.corePctOfGross >= guardrailConfig.minCorePct
                            ? `Healthy (≥${guardrailConfig.minCorePct}%)`
                            : `Below Floor (<${guardrailConfig.minCorePct}%)`}
                        </span>
                      </div>
                      <p className="text-[11px] text-base-content/55">
                        Long-term compounding ETFs &amp; Gold • Untouched by Wheel assignments
                      </p>
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <div className="text-lg font-black text-sky-400">
                      {guardrailsData.corePctOfGross.toFixed(1)}%
                    </div>
                    <div className="text-xs font-semibold text-base-content/70">
                      {formatCcy(convert(guardrailsData.coreUsd, 'USD', ccy))}
                    </div>
                  </div>
                </div>

                <progress
                  className="progress progress-info w-full h-2 my-1.5"
                  value={Math.min(100, guardrailsData.corePctOfGross)}
                  max={100}
                />

                <div className="flex flex-wrap gap-1.5 mt-2">
                  {guardrailsData.coreHoldings.map((h) => (
                    <button
                      type="button"
                      key={h.symbol}
                      disabled={updatingSymbol === h.symbol}
                      onClick={() => handleToggleAssetBucket(h.id, h.symbol, 'satellite')}
                      title={`Click to move ${h.symbol} to Active Satellite 🚀 (saved permanently)`}
                      className="px-2 py-0.5 rounded-md bg-sky-500/10 hover:bg-sky-500/25 border border-sky-500/20 hover:border-sky-400/50 text-[11px] font-mono font-semibold text-sky-300 transition-all cursor-pointer flex items-center gap-1 group"
                    >
                      <span>{h.symbol}</span>
                      <span className="opacity-75">{h.pctOfGross.toFixed(1)}%</span>
                      <span className="opacity-0 group-hover:opacity-100 text-[9px] text-emerald-300 transition-opacity">
                        →🚀
                      </span>
                    </button>
                  ))}
                </div>
                <div className="text-[10px] text-base-content/40 mt-1.5">
                  💡 Click any ticker chip to switch between Core 🛡️ and Satellite 🚀 (remembered permanently)
                </div>
              </div>

              {/* Bucket 2: Active Satellite & Wheel Pool */}
              <div className="card bg-base-100/60 backdrop-blur-md border border-emerald-500/20 p-4 rounded-2xl shadow-sm">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-2 h-9 rounded-full bg-emerald-500 shrink-0" />
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-base text-base-content">
                          🚀 Active Satellite &amp; Wheel Pool
                        </h3>
                        <span className="badge badge-xs bg-emerald-500/15 text-emerald-400 border-emerald-500/30 font-bold py-1 px-2">
                          Dynamic Pool
                        </span>
                      </div>
                      <p className="text-[11px] text-base-content/55">
                        Swing Stocks + Assigned Wheel Shares + Cash/Margin freely rotate here
                      </p>
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <div className="text-lg font-black text-emerald-400">
                      {guardrailsData.satellitePctOfGross.toFixed(1)}%
                    </div>
                    <div className="text-xs font-semibold text-base-content/70">
                      {formatCcy(convert(guardrailsData.satelliteEquitiesUsd, 'USD', ccy))}
                    </div>
                  </div>
                </div>

                <progress
                  className="progress progress-success w-full h-2 my-1.5"
                  value={Math.min(100, guardrailsData.satellitePctOfGross)}
                  max={100}
                />

                <div className="flex flex-wrap gap-1.5 mt-2">
                  {guardrailsData.satelliteHoldings.map((h) => (
                    <button
                      type="button"
                      key={h.symbol}
                      disabled={updatingSymbol === h.symbol}
                      onClick={() => handleToggleAssetBucket(h.id, h.symbol, 'core')}
                      title={`Click to move ${h.symbol} to Core Anchor 🛡️ (saved permanently)`}
                      className="px-2 py-0.5 rounded-md bg-emerald-500/10 hover:bg-emerald-500/25 border border-emerald-500/20 hover:border-emerald-400/50 text-[11px] font-mono font-semibold text-emerald-300 transition-all cursor-pointer flex items-center gap-1 group"
                    >
                      <span>{h.symbol}</span>
                      <span className="opacity-75">{h.pctOfGross.toFixed(1)}%</span>
                      <span className="opacity-0 group-hover:opacity-100 text-[9px] text-sky-300 transition-opacity">
                        →🛡️
                      </span>
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 pt-2 border-t border-base-content/10 text-[11px] font-mono text-base-content/70">
                  <span>
                    Equities: <strong>{formatCcy(convert(guardrailsData.satelliteEquitiesUsd, 'USD', ccy))}</strong>
                  </span>
                  <span>
                    Cash/Margin:{' '}
                    <strong className={guardrailsData.cashUsd < 0 ? 'text-rose-400' : 'text-emerald-400'}>
                      {formatCcy(convert(guardrailsData.cashUsd, 'USD', ccy))}
                    </strong>
                  </span>
                  <span>
                    Options Net:{' '}
                    <strong className={guardrailsData.optionsNetUsd < 0 ? 'text-amber-400' : 'text-emerald-400'}>
                      {formatCcy(convert(guardrailsData.optionsNetUsd, 'USD', ccy))}
                    </strong>
                  </span>
                </div>

                {guardrailsData.cashBreakdown && (
                  <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[10px] font-mono">
                    <span className="text-base-content/50">IBKR Cash Balances:</span>
                    {(['USD', 'EUR'] as const).map((curr) => {
                      const val = guardrailsData.cashBreakdown?.[curr];
                      if (val === undefined) return null;
                      return (
                        <span
                          key={curr}
                          className={`px-1.5 py-0.5 rounded border ${
                            val < 0
                              ? 'bg-rose-500/10 border-rose-500/25 text-rose-300'
                              : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                          }`}
                        >
                          {curr}: <strong>{formatNativeCcy(val, curr)}</strong>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* 2. GUARDRAIL 1: SINGLE-STOCK CONCENTRATION CAP */}
            <div className="card bg-base-100/60 backdrop-blur-md border border-base-content/10 p-4 rounded-2xl shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="font-bold text-sm sm:text-base flex items-center gap-2">
                    <span>🎯 Guardrail 1: Single-Stock Concentration Cap</span>
                    <span className="badge badge-sm font-mono bg-base-200 border-base-content/15">
                      Max {guardrailConfig.maxSingleStockPct}% / stock
                    </span>
                  </h3>
                  <p className="text-xs text-base-content/55">
                    Excludes diversified Core ETFs (SXR8, SXRV, 4GLD). Flags single stocks exceeding your concentration ceiling.
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                {guardrailsData.singleStockHoldings.slice(0, 5).map((st) => {
                  const isOverCap = st.pctOfGross > guardrailConfig.maxSingleStockPct;
                  const isNearCap =
                    !isOverCap && st.pctOfGross >= guardrailConfig.maxSingleStockPct * 0.8;
                  const barPct = Math.min(100, (st.pctOfGross / guardrailConfig.maxSingleStockPct) * 100);

                  return (
                    <div
                      key={st.symbol}
                      className={`p-3 rounded-xl border transition-all ${
                        isOverCap
                          ? 'bg-rose-500/10 border-rose-500/30'
                          : isNearCap
                            ? 'bg-amber-500/10 border-amber-500/25'
                            : 'bg-base-200/40 border-base-content/5'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-black text-sm text-base-content">
                            {st.symbol}
                          </span>
                          <span className="text-base-content/60 truncate max-w-[160px]">
                            {st.name}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-base-300/70 text-[10px] font-mono text-base-content/70">
                            {st.sector}
                          </span>
                          {st.coveredCallStrike && (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-[10px] font-mono font-bold">
                              ⚡ Covered Call {st.coveredCallStrike}C Active
                            </span>
                          )}
                          {st.protectivePutStrike && (
                            <span className="px-2 py-0.5 rounded bg-sky-500/20 border border-sky-500/30 text-sky-300 text-[10px] font-mono font-bold">
                              🛡️ Put Floor {st.protectivePutStrike}P
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-3 font-mono">
                          <span className="text-base-content/70">
                            {formatCcy(convert(st.valueUsd, 'USD', ccy))}
                          </span>
                          <span
                            className={`font-black text-sm ${
                              isOverCap
                                ? 'text-rose-400'
                                : isNearCap
                                  ? 'text-amber-400'
                                  : 'text-emerald-400'
                            }`}
                          >
                            {st.pctOfGross.toFixed(1)}% / {guardrailConfig.maxSingleStockPct}% Cap
                          </span>
                        </div>
                      </div>

                      <div className="w-full h-2 bg-base-300 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            isOverCap
                              ? 'bg-rose-500'
                              : isNearCap
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${barPct}%` }}
                        />
                      </div>

                      {isOverCap && (
                        <div className="text-[11px] text-rose-300/90 mt-1.5 flex items-center gap-1.5">
                          <FiAlertTriangle className="shrink-0" size={12} />
                          <span>
                            Over cap by <strong>+{(st.pctOfGross - guardrailConfig.maxSingleStockPct).toFixed(1)}%</strong>.{' '}
                            {st.coveredCallStrike
                              ? `Covered Call (${st.coveredCallStrike}C) is already working to trim/exit.`
                              : 'Avoid adding new shares/puts; consider writing Covered Calls to reduce weight.'}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. GUARDRAIL 2 & 3: SECTOR CONCENTRATION CAP + LEVERAGE & ASSIGNMENT RADAR */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Guardrail 2: Sector / Theme Cap */}
              <div className="card bg-base-100/60 backdrop-blur-md border border-base-content/10 p-4 rounded-2xl shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <h3 className="font-bold text-sm flex items-center gap-2">
                      <span>🧭 Guardrail 2: Sector / Theme Cap</span>
                      <span className="badge badge-xs font-mono bg-base-200 border-base-content/15 py-1 px-1.5">
                        Max {guardrailConfig.maxSectorPct}%
                      </span>
                    </h3>
                    <p className="text-[11px] text-base-content/55">
                      Prevents stacking multiple correlated stocks in the same theme
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5 mt-2">
                  {guardrailsData.sectors.map((sec) => {
                    const isOver = !sec.isCoreExempt && sec.pctOfGross > guardrailConfig.maxSectorPct;
                    const barPct = sec.isCoreExempt
                      ? Math.min(100, sec.pctOfGross)
                      : Math.min(100, (sec.pctOfGross / guardrailConfig.maxSectorPct) * 100);

                    return (
                      <div key={sec.name} className="text-xs">
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-bold truncate">{sec.name}</span>
                            <span className="text-[10px] font-mono text-base-content/50 truncate">
                              ({sec.symbols.join(', ')})
                            </span>
                          </div>
                          <span
                            className={`font-mono font-bold shrink-0 ${
                              sec.isCoreExempt
                                ? 'text-sky-400'
                                : isOver
                                  ? 'text-rose-400'
                                  : 'text-emerald-400'
                            }`}
                          >
                            {sec.pctOfGross.toFixed(1)}%
                            {!sec.isCoreExempt && ` / ${guardrailConfig.maxSectorPct}%`}
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-base-300 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${
                              sec.isCoreExempt
                                ? 'bg-sky-500'
                                : isOver
                                  ? 'bg-rose-500'
                                  : 'bg-emerald-500'
                            }`}
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Guardrail 3: Leverage, Margin & Short Put Assignment Radar */}
              <div className="card bg-base-100/60 backdrop-blur-md border border-base-content/10 p-4 rounded-2xl shadow-sm flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <h3 className="font-bold text-sm flex items-center gap-2">
                        <span>⚡ Guardrail 3: Leverage &amp; Put Assignment Radar</span>
                      </h3>
                      <p className="text-[11px] text-base-content/55">
                        Tracks Gross Exposure vs Net Equity (NLV) &amp; pending Put obligations
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-lg font-mono font-black text-sm border ${
                        guardrailsData.leverageRatio <= 1.02
                          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                          : guardrailsData.leverageRatio <= guardrailConfig.maxLeverageRatio
                            ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                            : 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                      }`}
                    >
                      {guardrailsData.leverageRatio.toFixed(2)}x Leverage
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 my-3 text-xs font-mono">
                    <div className="p-2.5 rounded-xl bg-base-200/50 border border-base-content/5">
                      <div className="text-[10px] text-base-content/50 uppercase">Gross Assets</div>
                      <div className="text-sm font-black text-base-content mt-0.5">
                        {formatCcy(convert(guardrailsData.grossEquitiesUsd, 'USD', ccy))}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-base-200/50 border border-base-content/5">
                      <div className="text-[10px] text-base-content/50 uppercase">Net Equity (NLV)</div>
                      <div className="text-sm font-black text-emerald-400 mt-0.5">
                        {formatCcy(convert(guardrailsData.netEquityUsd, 'USD', ccy))}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-base-200/50 border border-base-content/5">
                      <div className="text-[10px] text-base-content/50 uppercase">Cash / Margin Loan</div>
                      <div
                        className={`text-sm font-black mt-0.5 ${
                          guardrailsData.cashUsd < 0 ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {formatCcy(convert(guardrailsData.cashUsd, 'USD', ccy))}
                      </div>
                      {guardrailsData.cashBreakdown && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 pt-1 border-t border-base-content/10 text-[10px]">
                          {(['USD', 'EUR'] as const).map((curr) => {
                            const val = guardrailsData.cashBreakdown?.[curr];
                            if (val === undefined) return null;
                            return (
                              <span
                                key={curr}
                                className={val < 0 ? 'text-rose-300/90' : 'text-emerald-300/90'}
                              >
                                {curr}: <strong>{formatNativeCcy(val, curr)}</strong>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div className="p-2.5 rounded-xl bg-base-200/50 border border-base-content/5">
                      <div className="text-[10px] text-base-content/50 uppercase">Short Option Risk</div>
                      <div className="text-sm font-black text-amber-400 mt-0.5">
                        {formatCcy(optionsMetrics.sellAssignmentRisk)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="text-[11px] px-3 py-2 rounded-xl bg-base-200/60 border border-base-content/10 text-base-content/75">
                  {guardrailsData.leverageRatio > guardrailConfig.maxLeverageRatio ? (
                    <span className="text-rose-300">
                      ⚠️ <strong>Margin Alert:</strong> Gross exposure is{' '}
                      <strong>{guardrailsData.leverageRatio.toFixed(2)}x</strong> your Net Equity (Ceiling:{' '}
                      {guardrailConfig.maxLeverageRatio.toFixed(2)}x) due to assigned shares on margin. Prioritize reducing margin via Covered Calls before selling new naked/cash-secured puts.
                    </span>
                  ) : (
                    <span className="text-emerald-300">
                      ✅ <strong>Leverage Healthy:</strong> Gross exposure ({guardrailsData.leverageRatio.toFixed(2)}x) is within your {guardrailConfig.maxLeverageRatio.toFixed(2)}x ceiling.
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ════════════════════════════════════════════════════════════════════════
             MODE 1: CLASSIC CATEGORY ALLOCATIONS (GÖKER'S MODE — UNCHANGED)
             ════════════════════════════════════════════════════════════════════════ */
          <>
            {sortedCategories.map((cat) => {
              const isUncategorized = cat.id === 'uncategorized';
              const isShortCategory = cat.target_percentage < 0;
              const absActual = Math.abs(cat.actual_percentage);
              const absTarget = Math.abs(cat.target_percentage);

              const diff = isShortCategory
                ? absActual - absTarget
                : cat.actual_percentage - cat.target_percentage;

              const dynamicMargin = Math.max(absTarget * 0.1, 1.0);
              const isOverexposed = diff > dynamicMargin;
              const isUnderexposed = diff < -dynamicMargin;

              let statusColor = 'text-success';
              let badgeClass = 'badge-success/10 text-success border-success/20';
              let Icon = FiCheck;
              let statusText = 'Balanced';
              let progressColor = 'progress-success';
              let rebalanceHint = '';

              const lastHistory =
                history.length > 0 ? history[history.length - 2] : null;
              const prevAlloc = lastHistory?.allocation.find(
                (a) => a.category_id === cat.id
              );

              const cCatValue = convert(cat.value, 'USD', ccy);
              const cPrevAllocVal = prevAlloc ? convert(prevAlloc.value, 'USD', ccy) : 0;
              const cDailyPnl = prevAlloc ? cCatValue - cPrevAllocVal : 0;
              const isProfit = cDailyPnl >= 0;

              if (!isUncategorized) {
                if (isShortCategory) {
                  if (isOverexposed) {
                    statusColor = 'text-secondary';
                    badgeClass = 'badge-secondary/10 text-secondary border-secondary/20';
                    Icon = FiArrowDown;
                    statusText = `Over-exposed (${diff.toFixed(1)}%)`;
                    progressColor = 'progress-secondary';
                    rebalanceHint = 'Consider closing positions';
                  } else if (isUnderexposed) {
                    statusColor = 'text-info';
                    badgeClass = 'badge-info/10 text-info border-info/20';
                    Icon = FiArrowUp;
                    statusText = `Under-exposed (${diff.toFixed(1)}%)`;
                    progressColor = 'progress-info';
                    rebalanceHint = 'Short budget available';
                  } else {
                    statusText = 'Short On Target';
                  }
                } else {
                  if (isOverexposed) {
                    statusColor = 'text-error';
                    badgeClass = 'badge-error/10 text-error border-error/20';
                    Icon = FiArrowUp;
                    statusText = `Overweight (+${diff.toFixed(1)}%)`;
                    progressColor = 'progress-error';
                    rebalanceHint = 'Consider trimming';
                  } else if (isUnderexposed) {
                    statusColor = 'text-warning';
                    badgeClass = 'badge-warning/10 text-warning border-warning/20';
                    Icon = FiArrowDown;
                    statusText = `Underweight (${diff.toFixed(1)}%)`;
                    progressColor = 'progress-warning';
                    rebalanceHint = 'Consider adding';
                  }
                }
              }

              const progressValue = computeProgressValue(
                cat.actual_percentage,
                cat.target_percentage
              );

              if (isUncategorized) {
                return (
                  <div
                    key={cat.id}
                    className="card bg-warning/10 backdrop-blur-md border border-warning/30 shadow-sm p-4 rounded-2xl"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-4 w-full">
                      <div className="sm:col-span-4 flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-warning/20 text-warning flex items-center justify-center shrink-0">
                          <FiAlertTriangle size={20} />
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-bold text-sm text-warning truncate">
                            Uncategorized Assets
                          </h3>
                          <span className="badge badge-warning/20 text-warning border-warning/30 badge-xs font-semibold py-1 px-1.5 mt-0.5">
                            Action Needed
                          </span>
                        </div>
                      </div>

                      <div className="sm:col-span-4 flex flex-col items-start sm:items-center justify-center text-left sm:text-center min-w-0">
                        <span className="text-lg sm:text-xl font-extrabold tracking-tight">
                          {formatCcy(cCatValue)}
                        </span>
                        <span className="text-xs text-base-content/60 mt-0.5">
                          Needs Classification
                        </span>
                      </div>

                      <div className="sm:col-span-4 flex items-center justify-end w-full">
                        <Link
                          href="/positions"
                          className="btn btn-warning btn-sm shrink-0"
                        >
                          Fix Positions
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              }

              if (cat.id === 'options_sell') {
                const isDanger = optionsMetrics.sellAssignmentRisk > totalPortfolioValue;
                const coveragePct =
                  totalPortfolioValue > 0
                    ? (optionsMetrics.sellAssignmentRisk / totalPortfolioValue) * 100
                    : 0;

                return (
                  <div
                    key={cat.id}
                    onClick={() => handleCardClick(cat)}
                    className="card bg-base-100/60 backdrop-blur-md cursor-pointer border border-base-content/10 shadow-sm transition-all duration-200 hover:border-primary/40 hover:shadow-md hover:bg-base-100 p-4 rounded-2xl group"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-4 w-full">
                      <div className="sm:col-span-4 flex items-center gap-3 min-w-0">
                        <div
                          className="w-1.5 h-10 rounded-full shrink-0"
                          style={{ backgroundColor: cat.color || '#ef4444' }}
                        />
                        <div className="flex flex-col min-w-0">
                          <span className="font-bold text-base text-base-content truncate group-hover:text-primary transition-colors">
                            {cat.name}
                          </span>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span
                              className={`badge ${
                                isDanger
                                  ? 'badge-error/10 text-error border-error/20'
                                  : 'badge-success/10 text-success border-success/20'
                              } badge-xs font-semibold gap-1 py-1 px-1.5 shrink-0`}
                            >
                              {isDanger ? <FiAlertTriangle size={10} /> : <FiSun size={10} />}
                              {isDanger ? 'High Risk' : 'Safe'}
                            </span>
                            <span className="text-[11px] opacity-50 truncate hidden xl:inline-block">
                              • Short Option Exposure
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="sm:col-span-4 flex flex-col items-start sm:items-center justify-center text-left sm:text-center min-w-0">
                        <span className="text-lg sm:text-xl font-extrabold tracking-tight">
                          {formatCcy(cCatValue)}
                        </span>
                        <span className="text-xs text-base-content/60 mt-0.5">
                          Assignment Risk:{' '}
                          <span className={isDanger ? 'text-error font-bold' : 'font-semibold'}>
                            {formatCcy(optionsMetrics.sellAssignmentRisk)}
                          </span>
                        </span>
                      </div>

                      <div className="sm:col-span-4 flex items-center justify-end gap-2 w-full min-w-0">
                        <div className="w-full flex flex-col justify-center">
                          <div className="flex items-center justify-between text-xs font-semibold mb-1">
                            <span className="opacity-60">Portfolio Coverage</span>
                            <span className={isDanger ? 'text-error font-bold' : 'text-success font-bold'}>
                              {coveragePct.toFixed(1)}%
                            </span>
                          </div>
                          <progress
                            className={`progress w-full h-2 ${isDanger ? 'progress-error' : 'progress-success'}`}
                            value={Math.min(coveragePct, 100)}
                            max={100}
                          />
                        </div>

                        <div className="hidden sm:flex items-center text-base-content/20 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0 pl-1">
                          <FiChevronRight size={18} />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }

              if (cat.id === 'options_buy') {
                const allocPct =
                  totalPortfolioValue > 0
                    ? (optionsMetrics.buyPremiumPaid / totalPortfolioValue) * 100
                    : 0;

                return (
                  <div
                    key={cat.id}
                    onClick={() => handleCardClick(cat)}
                    className="card bg-base-100/60 backdrop-blur-md cursor-pointer border border-base-content/10 shadow-sm transition-all duration-200 hover:border-primary/40 hover:shadow-md hover:bg-base-100 p-4 rounded-2xl group"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-4 w-full">
                      <div className="sm:col-span-4 flex items-center gap-3 min-w-0">
                        <div
                          className="w-1.5 h-10 rounded-full shrink-0"
                          style={{ backgroundColor: cat.color || '#84cc16' }}
                        />
                        <div className="flex flex-col min-w-0">
                          <span className="font-bold text-base text-base-content truncate group-hover:text-primary transition-colors">
                            {cat.name}
                          </span>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="badge badge-info/10 text-info border-info/20 badge-xs font-semibold gap-1 py-1 px-1.5 shrink-0">
                              <FiActivity size={10} /> Long Option
                            </span>
                            <span className="text-[11px] opacity-50 truncate hidden xl:inline-block">
                              • Premium Capital
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="sm:col-span-4 flex flex-col items-start sm:items-center justify-center text-left sm:text-center min-w-0">
                        <span className="text-lg sm:text-xl font-extrabold tracking-tight">
                          {formatCcy(cCatValue)}
                        </span>
                        <span className="text-xs text-base-content/60 mt-0.5">
                          Premium Paid: <span className="font-semibold">{formatCcy(optionsMetrics.buyPremiumPaid)}</span>
                        </span>
                      </div>

                      <div className="sm:col-span-4 flex items-center justify-end gap-2 w-full min-w-0">
                        <div className="w-full flex flex-col justify-center">
                          <div className="flex items-center justify-between text-xs font-semibold mb-1">
                            <span className="opacity-60">Portfolio Allocation</span>
                            <span className="text-info font-bold">{allocPct.toFixed(1)}%</span>
                          </div>
                          <progress
                            className="progress w-full h-2 progress-info"
                            value={Math.min(allocPct, 100)}
                            max={100}
                          />
                        </div>

                        <div className="hidden sm:flex items-center text-base-content/20 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0 pl-1">
                          <FiChevronRight size={18} />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={cat.id}
                  onClick={() => handleCardClick(cat)}
                  className="card bg-base-100/60 backdrop-blur-md cursor-pointer border border-base-content/10 shadow-sm transition-all duration-200 hover:border-primary/40 hover:shadow-md hover:bg-base-100 p-4 rounded-2xl group"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-4 w-full">
                    <div className="sm:col-span-4 flex items-center gap-3 min-w-0">
                      <div
                        className="w-1.5 h-10 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color || '#3ABFF8' }}
                      />
                      <div className="flex flex-col min-w-0">
                        <span className="font-bold text-base text-base-content truncate group-hover:text-primary transition-colors">
                          {cat.name}
                        </span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className={`badge ${badgeClass} badge-xs font-semibold gap-1 py-1 px-1.5 shrink-0`}>
                            <Icon size={10} /> {statusText}
                          </span>
                          {rebalanceHint && (
                            <span className="text-[11px] opacity-50 truncate hidden xl:inline-block">
                              • {rebalanceHint}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="sm:col-span-4 flex flex-col items-start sm:items-center justify-center text-left sm:text-center min-w-0">
                      <span className="text-lg sm:text-xl font-extrabold tracking-tight">
                        {formatCcy(cCatValue)}
                      </span>
                      {cat.id === 'cash' && guardrailsData.cashBreakdown && (
                        <div className="flex flex-wrap items-center justify-center gap-1.5 mt-0.5 text-[10px] font-mono">
                          {(['USD', 'EUR'] as const).map((curr) => {
                            const val = guardrailsData.cashBreakdown?.[curr];
                            if (val === undefined) return null;
                            return (
                              <span
                                key={curr}
                                className={`px-1.5 py-0.2 rounded border ${
                                  val < 0
                                    ? 'bg-rose-500/10 border-rose-500/25 text-rose-300'
                                    : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                                }`}
                              >
                                {curr}: <strong>{formatNativeCcy(val, curr)}</strong>
                              </span>
                            );
                          })}
                        </div>
                      )}
                      <div
                        className={`flex items-center text-xs font-semibold ${
                          isProfit ? 'text-success' : 'text-error'
                        } mt-0.5 ${prevAlloc ? 'visible' : 'invisible'}`}
                      >
                        {isProfit ? (
                          <FiArrowUp className="mr-0.5 shrink-0" size={12} />
                        ) : (
                          <FiArrowDown className="mr-0.5 shrink-0" size={12} />
                        )}
                        <span>{formatCcy(Math.abs(cDailyPnl))}</span>
                        <span className="ml-1 opacity-80 text-[11px]">
                          ({isProfit ? '+' : ''}
                          {(prevAlloc && prevAlloc.value !== 0
                            ? (cDailyPnl / Math.abs(cPrevAllocVal)) * 100
                            : 0
                          ).toFixed(1)}
                          %)
                        </span>
                      </div>
                    </div>

                    <div className="sm:col-span-4 flex items-center justify-end gap-2 w-full min-w-0">
                      <div className="w-full flex flex-col justify-center">
                        <div className="flex items-center justify-between text-xs font-semibold mb-1">
                          <span className={statusColor}>
                            {cat.actual_percentage.toFixed(1)}%{' '}
                            <span className="text-base-content/60 font-normal">Actual</span>
                          </span>
                          <span className="text-base-content/70">
                            {cat.target_percentage.toFixed(1)}%{' '}
                            <span className="opacity-50 font-normal">Target</span>
                          </span>
                        </div>
                        <progress
                          className={`progress w-full h-2 ${progressColor}`}
                          value={progressValue}
                          max={100}
                        />
                      </div>

                      <div className="hidden sm:flex items-center text-base-content/20 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0 pl-1">
                        <FiChevronRight size={18} />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>
    </>
  );
};

