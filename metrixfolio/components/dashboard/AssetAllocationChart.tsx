'use client';

import React, { useMemo, useState, useRef, useEffect } from 'react';
import { Asset } from '@/types/positions';

interface AssetAllocationChartProps {
  assets: Asset[];
  totalValue: number;
}

interface AllocationItem {
  id: string;
  symbol: string;
  name: string;
  sector: string;
  isCash: boolean;
  amount: number;
  avgCost: number;
  currentPrice: number;
  value: number;
  costBasis: number;
  unrealizedPnl: number;
  pnlPercent: number;
  percent: number; // 0..1
  colorIndex: number;
}

interface TreemapRect<T> {
  item: T;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface SectorGroup {
  name: string;
  value: number;
  percent: number;
  weightedPnlPct: number;
  items: AllocationItem[];
}

const ALLOCATION_PALETTE = [
  '#6366f1', // indigo-500
  '#8b5cf6', // violet-500
  '#3b82f6', // blue-500
  '#14b8a6', // teal-500
  '#a855f7', // purple-500
  '#0ea5e9', // sky-500
  '#10b981', // emerald-500
  '#ec4899', // pink-500
  '#f59e0b', // amber-500
  '#06b6d4', // cyan-500
  '#f43f5e', // rose-500
  '#eab308', // yellow-500
];

/**
 * TradingView Pro / Modern Dark Finviz color scale:
 * Crisp, alive, high-contrast emerald & rose-crimson tones (neither washed-out nor blinding neon)
 */
function getFinvizPnlStyle(pnlPct: number, isCash: boolean): {
  bg: string;
  border: string;
  text: string;
  subText: string;
} {
  if (isCash) {
    return {
      bg: 'linear-gradient(145deg, #1e293b 0%, #0f172a 100%)',
      border: 'rgba(148, 163, 184, 0.35)',
      text: '#f8fafc',
      subText: '#94a3b8',
    };
  }

  if (pnlPct >= 25) {
    return {
      bg: 'linear-gradient(145deg, #059669 0%, #047857 100%)',
      border: 'rgba(52, 211, 153, 0.5)',
      text: '#ffffff',
      subText: '#d1fae5',
    };
  }
  if (pnlPct >= 10) {
    return {
      bg: 'linear-gradient(145deg, #047857 0%, #065f46 100%)',
      border: 'rgba(52, 211, 153, 0.4)',
      text: '#ffffff',
      subText: '#a7f3d0',
    };
  }
  if (pnlPct >= 3) {
    return {
      bg: 'linear-gradient(145deg, #065f46 0%, #064e3b 100%)',
      border: 'rgba(16, 185, 129, 0.35)',
      text: '#f0fdf4',
      subText: '#6ee7b7',
    };
  }
  if (pnlPct > 0.15) {
    return {
      bg: 'linear-gradient(145deg, #0f5132 0%, #0a3622 100%)',
      border: 'rgba(16, 185, 129, 0.28)',
      text: '#ecfdf5',
      subText: '#6ee7b7',
    };
  }
  if (pnlPct >= -0.15) {
    return {
      bg: 'linear-gradient(145deg, #1e293b 0%, #111827 100%)',
      border: 'rgba(148, 163, 184, 0.3)',
      text: '#f8fafc',
      subText: '#cbd5e1',
    };
  }
  if (pnlPct > -3) {
    return {
      bg: 'linear-gradient(145deg, #4c1d2e 0%, #351320 100%)',
      border: 'rgba(251, 113, 133, 0.28)',
      text: '#fff1f2',
      subText: '#fda4af',
    };
  }
  if (pnlPct > -10) {
    return {
      bg: 'linear-gradient(145deg, #701a35 0%, #521227 100%)',
      border: 'rgba(251, 113, 133, 0.35)',
      text: '#fff1f2',
      subText: '#fda4af',
    };
  }
  if (pnlPct > -25) {
    return {
      bg: 'linear-gradient(145deg, #881337 0%, #680e2a 100%)',
      border: 'rgba(251, 113, 133, 0.42)',
      text: '#ffffff',
      subText: '#fecdd3',
    };
  }
  return {
    bg: 'linear-gradient(145deg, #9f1239 0%, #7f1030 100%)',
    border: 'rgba(253, 164, 175, 0.5)',
    text: '#ffffff',
    subText: '#ffe4e6',
  };
}

/**
 * Bruls-Huizing-van Wijk Squarified Treemap Algorithm
 */
function computeSquarifiedTreemap<T extends { value: number }>(
  items: T[],
  x: number,
  y: number,
  w: number,
  h: number
): TreemapRect<T>[] {
  const valid = items.filter((it) => it.value > 0);
  if (valid.length === 0 || w <= 0 || h <= 0) return [];

  const totalVal = valid.reduce((sum, it) => sum + it.value, 0);
  if (totalVal <= 0) return [];

  const totalArea = w * h;
  const normalized = valid
    .map((item) => ({
      item,
      area: (item.value / totalVal) * totalArea,
    }))
    .sort((a, b) => b.area - a.area);

  const results: TreemapRect<T>[] = [];
  let curX = x;
  let curY = y;
  let curW = w;
  let curH = h;

  const worstAspectRatio = (row: { area: number }[], sideLength: number) => {
    if (row.length === 0 || sideLength <= 0) return Infinity;
    let sumArea = 0;
    let maxArea = 0;
    let minArea = Infinity;
    for (const r of row) {
      sumArea += r.area;
      if (r.area > maxArea) maxArea = r.area;
      if (r.area < minArea) minArea = r.area;
    }
    if (sumArea <= 0 || minArea <= 0) return Infinity;
    const s2 = sumArea * sumArea;
    const w2 = sideLength * sideLength;
    return Math.max((w2 * maxArea) / s2, s2 / (w2 * minArea));
  };

  const layoutRow = (row: { item: T; area: number }[]) => {
    const sumArea = row.reduce((acc, r) => acc + r.area, 0);
    if (sumArea <= 0) return;

    if (curW >= curH) {
      // Lay out as a vertical column on the left
      const colW = curH > 0 ? sumArea / curH : 0;
      let offsetY = curY;
      for (const r of row) {
        const itemH = colW > 0 ? r.area / colW : 0;
        results.push({
          item: r.item,
          x: curX,
          y: offsetY,
          w: colW,
          h: itemH,
        });
        offsetY += itemH;
      }
      curX += colW;
      curW = Math.max(0, curW - colW);
    } else {
      // Lay out as a horizontal row on the top
      const rowH = curW > 0 ? sumArea / curW : 0;
      let offsetX = curX;
      for (const r of row) {
        const itemW = rowH > 0 ? r.area / rowH : 0;
        results.push({
          item: r.item,
          x: offsetX,
          y: curY,
          w: itemW,
          h: rowH,
        });
        offsetX += itemW;
      }
      curY += rowH;
      curH = Math.max(0, curH - rowH);
    }
  };

  let currentRow: { item: T; area: number }[] = [];
  for (const entry of normalized) {
    const side = Math.min(curW, curH);
    if (currentRow.length === 0) {
      currentRow.push(entry);
    } else {
      const currentWorst = worstAspectRatio(currentRow, side);
      const nextWorst = worstAspectRatio([...currentRow, entry], side);
      if (nextWorst <= currentWorst) {
        currentRow.push(entry);
      } else {
        layoutRow(currentRow);
        currentRow = [entry];
      }
    }
  }
  if (currentRow.length > 0) {
    layoutRow(currentRow);
  }

  return results;
}

const GROUP_MODE_STORAGE_KEY = 'metrixfolio_allocation_group_mode';
const COLOR_MODE_STORAGE_KEY = 'metrixfolio_allocation_color_mode';

export const AssetAllocationChart = ({ assets, totalValue }: AssetAllocationChartProps) => {
  const [groupMode, setGroupMode] = useState<'all' | 'sector'>('all');
  const [colorMode, setColorMode] = useState<'pnl' | 'weight'>('pnl');
  const [hoveredSymbol, setHoveredSymbol] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 1000, height: 440 });

  useEffect(() => {
    try {
      const savedGroup = localStorage.getItem(GROUP_MODE_STORAGE_KEY);
      if (savedGroup === 'all' || savedGroup === 'sector') {
        setGroupMode(savedGroup);
      }
      const savedColor = localStorage.getItem(COLOR_MODE_STORAGE_KEY);
      if (savedColor === 'pnl' || savedColor === 'weight') {
        setColorMode(savedColor);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleGroupModeChange = (mode: 'all' | 'sector') => {
    setGroupMode(mode);
    try {
      localStorage.setItem(GROUP_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  const handleColorModeChange = (mode: 'pnl' | 'weight') => {
    setColorMode(mode);
    try {
      localStorage.setItem(COLOR_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setDimensions({ width: rect.width, height: rect.height });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { data, sectorGroups, negativeCashAsset, totalAllocatedValue } = useMemo(() => {
    if (!assets || assets.length === 0) {
      return { data: [], sectorGroups: [], negativeCashAsset: null, totalAllocatedValue: 0 };
    }

    // Filter out options as they distort the underlying asset allocation
    const nonOptionAssets = assets.filter((a) => {
      const isOption =
        a.type === 'OPTION' ||
        Boolean(a.strike) ||
        Boolean(a.expiry) ||
        Boolean(a.right) ||
        a.category_id === 'options' ||
        a.category_id === 'options_buy' ||
        a.category_id === 'options_sell' ||
        (typeof a.id === 'string' && a.id.includes('_OPT_'));
      return !isOption;
    });

    if (nonOptionAssets.length === 0) {
      return { data: [], sectorGroups: [], negativeCashAsset: null, totalAllocatedValue: 0 };
    }

    // Calculate true signed market value (NEVER Math.abs negative cash/margin!)
    const calculatedAssets = nonOptionAssets.map((a) => {
      const amt = a.amount || 0;
      const price = a.current_price || 0;
      const avgCost = a.avg_cost || 0;
      const mult = a.multiplier || 1;

      const val =
        a.metrics?.market_value?.USD ??
        (a.market_value !== undefined ? a.market_value : amt * price * mult);

      const costBasis =
        a.metrics?.cost_basis?.USD ??
        Math.abs(amt * avgCost * mult);

      const unrealizedPnl =
        a.metrics?.unrealized_pnl?.USD ??
        (a.unrealized_pnl !== undefined ? a.unrealized_pnl : (price - avgCost) * amt * mult);

      const isCash = a.type === 'CASH' || a.category_id === 'cash';
      const pnlPercent = isCash
        ? 0
        : a.metrics?.pnl_percent !== undefined
          ? a.metrics.pnl_percent
          : costBasis > 0
            ? (unrealizedPnl / costBasis) * 100
            : 0;

      let sector = a.sector || (isCash ? 'Cash & Liquidity' : a.category_id === 'crypto' ? 'Crypto' : 'Equities');
      if (a.symbol === 'SXRV' || a.id?.includes('SXRV')) {
        sector = 'Technology';
      } else if (isCash) {
        sector = 'Cash & Liquidity';
      } else if (sector === 'Unknown') {
        sector = 'Other';
      }

      return {
        ...a,
        calculatedValue: val,
        calculatedCostBasis: costBasis,
        calculatedPnl: unrealizedPnl,
        calculatedPnlPct: pnlPercent,
        resolvedSector: sector,
        isCash,
      };
    });

    const negCash = calculatedAssets.find(
      (a) => a.isCash && a.calculatedValue <= 0
    );

    const positiveAssets = calculatedAssets.filter((a) => a.calculatedValue > 0);
    if (positiveAssets.length === 0) {
      return { data: [], sectorGroups: [], negativeCashAsset: negCash || null, totalAllocatedValue: 0 };
    }

    const totalAllocated = positiveAssets.reduce((sum, item) => sum + item.calculatedValue, 0);
    const denominator = totalAllocated > 0 ? totalAllocated : totalValue;

    positiveAssets.sort((a, b) => b.calculatedValue - a.calculatedValue);

    const items: AllocationItem[] = positiveAssets.map((a, idx) => ({
      id: a.id || a.symbol,
      symbol: a.symbol,
      name: a.name || a.symbol,
      sector: a.resolvedSector,
      isCash: a.isCash,
      amount: a.amount || 0,
      avgCost: a.avg_cost || 0,
      currentPrice: a.current_price || 0,
      value: a.calculatedValue,
      costBasis: a.calculatedCostBasis,
      unrealizedPnl: a.calculatedPnl,
      pnlPercent: a.calculatedPnlPct,
      percent: denominator > 0 ? a.calculatedValue / denominator : 0,
      colorIndex: idx,
    }));

    // Build Sector Groups for "By Sector" Finviz mode
    const secMap = new Map<string, SectorGroup>();
    for (const item of items) {
      if (!secMap.has(item.sector)) {
        secMap.set(item.sector, {
          name: item.sector,
          value: 0,
          percent: 0,
          weightedPnlPct: 0,
          items: [],
        });
      }
      const g = secMap.get(item.sector)!;
      g.value += item.value;
      g.items.push(item);
    }

    const groups = Array.from(secMap.values())
      .map((g) => {
        const pct = denominator > 0 ? g.value / denominator : 0;
        const totalCost = g.items.reduce((s, i) => s + i.costBasis, 0);
        const totalPnl = g.items.reduce((s, i) => s + i.unrealizedPnl, 0);
        return {
          ...g,
          percent: pct,
          weightedPnlPct: totalCost > 0 ? (totalPnl / totalCost) * 100 : 0,
          items: g.items.sort((a, b) => b.value - a.value),
        };
      })
      .sort((a, b) => b.value - a.value);

    return {
      data: items,
      sectorGroups: groups,
      negativeCashAsset: negCash || null,
      totalAllocatedValue: totalAllocated,
    };
  }, [assets, totalValue]);

  const flatRects = useMemo(() => {
    return computeSquarifiedTreemap(data, 0, 0, dimensions.width, dimensions.height);
  }, [data, dimensions.width, dimensions.height]);

  const sectorRects = useMemo(() => {
    const outer = computeSquarifiedTreemap(sectorGroups, 0, 0, dimensions.width, dimensions.height);
    return outer.map((secRect) => {
      const headerH = secRect.h > 48 && secRect.w > 70 ? 22 : 0;
      const pad = 2;
      const innerX = secRect.x + pad;
      const innerY = secRect.y + headerH + pad;
      const innerW = Math.max(0, secRect.w - pad * 2);
      const innerH = Math.max(0, secRect.h - headerH - pad * 2);
      const children = computeSquarifiedTreemap(secRect.item.items, innerX, innerY, innerW, innerH);
      return {
        ...secRect,
        headerH,
        children,
      };
    });
  }, [sectorGroups, dimensions.width, dimensions.height]);

  if (data.length === 0) return null;

  const activeItem =
    data.find((d) => d.symbol === hoveredSymbol) || data[0];

  const formatUsd = (val: number, showSign = false) => {
    const sign = val < 0 ? '-' : showSign && val > 0 ? '+' : '';
    return `${sign}$${Math.abs(val).toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })}`;
  };

  const formatPct = (val: number, showSign = false) => {
    const sign = showSign && val > 0 ? '+' : '';
    return `${sign}${val.toFixed(1)}%`;
  };

  const renderTile = (rect: TreemapRect<AllocationItem>) => {
    const { item, x, y, w, h } = rect;
    const isHovered = hoveredSymbol === item.symbol;
    const weightPct = item.percent * 100;

    const pnlStyle = getFinvizPnlStyle(item.pnlPercent, item.isCash);
    const paletteColor = ALLOCATION_PALETTE[item.colorIndex % ALLOCATION_PALETTE.length];

    const bgStyle =
      colorMode === 'pnl'
        ? pnlStyle.bg
        : `linear-gradient(145deg, ${paletteColor}dd 0%, ${paletteColor}99 100%)`;

    const borderColor = isHovered
      ? 'rgba(255, 255, 255, 0.95)'
      : colorMode === 'pnl'
        ? pnlStyle.border
        : 'rgba(255, 255, 255, 0.18)';

    // Adaptive typography sizing based on tile pixel dimensions
    const minSide = Math.min(w, h);
    const area = w * h;
    const isHuge = w >= 170 && h >= 120;
    const isLarge = w >= 115 && h >= 82;
    const isMedium = w >= 72 && h >= 52;
    const isSmall = w >= 44 && h >= 30;
    const isTiny = !isSmall;

    const symbolFontSize = isHuge
      ? Math.min(28, Math.max(18, Math.floor(minSide * 0.17)))
      : isLarge
        ? Math.min(20, Math.max(14, Math.floor(minSide * 0.18)))
        : isMedium
          ? 13
          : isSmall
            ? 11
            : 9;

    const weightFontSize = isHuge ? 16 : isLarge ? 13 : isMedium ? 11 : 9;

    return (
      <div
        key={item.id}
        onMouseEnter={() => setHoveredSymbol(item.symbol)}
        style={{
          left: `${x}px`,
          top: `${y}px`,
          width: `${Math.max(0, w)}px`,
          height: `${Math.max(0, h)}px`,
          padding: '2px',
        }}
        className="absolute transition-all duration-300 select-none"
      >
        <div
          style={{
            background: bgStyle,
            borderColor,
            boxShadow: isHovered
              ? '0 0 0 1px rgba(255,255,255,0.7), 0 8px 20px -4px rgba(0,0,0,0.6)'
              : 'inset 0 1px 0 0 rgba(255,255,255,0.12)',
          }}
          className={`w-full h-full rounded-[6px] border flex flex-col items-center justify-center text-center overflow-hidden px-1.5 py-1 cursor-pointer transition-transform duration-150 ${
            isHovered ? 'z-20 scale-[1.01]' : 'z-10'
          }`}
        >
          {!isTiny ? (
            <>
              {/* Symbol */}
              <span
                style={{
                  fontSize: `${symbolFontSize}px`,
                  color: pnlStyle.text,
                  textShadow: '0 1px 3px rgba(0,0,0,0.55)',
                }}
                className="font-black font-mono tracking-tight leading-none truncate max-w-full"
              >
                {item.symbol}
              </span>

              {/* Company Name on Huge Tiles */}
              {isHuge && item.name && item.name !== item.symbol && (
                <span
                  className="text-[10px] font-medium truncate max-w-[90%] opacity-75 mt-0.5 leading-tight"
                  style={{ color: pnlStyle.subText }}
                >
                  {item.name}
                </span>
              )}

              {/* Portfolio Weight % */}
              <span
                style={{
                  fontSize: `${weightFontSize}px`,
                  color: pnlStyle.text,
                  textShadow: '0 1px 2px rgba(0,0,0,0.45)',
                }}
                className="font-mono font-extrabold leading-tight mt-0.5"
              >
                {weightPct.toFixed(1)}%
              </span>

              {/* P&L % and/or Dollar Value on Medium+ Tiles */}
              {isMedium && (
                <div className="flex items-center justify-center gap-1.5 mt-0.5 flex-wrap">
                  {!item.isCash ? (
                    <span
                      className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded bg-black/25 backdrop-blur-xs"
                      style={{ color: pnlStyle.subText }}
                    >
                      {formatPct(item.pnlPercent, true)}
                    </span>
                  ) : (
                    <span
                      className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.2 rounded bg-black/25"
                      style={{ color: pnlStyle.subText }}
                    >
                      CASH
                    </span>
                  )}

                  {isLarge && area > 13500 && (
                    <span
                      className="text-[10px] font-mono font-semibold opacity-85"
                      style={{ color: pnlStyle.text }}
                    >
                      {formatUsd(item.value)}
                    </span>
                  )}
                </div>
              )}
            </>
          ) : (
            w >= 24 &&
            h >= 16 && (
              <span
                className="text-[8px] font-mono font-black leading-none truncate max-w-full"
                style={{ color: pnlStyle.text }}
              >
                {item.symbol}
              </span>
            )
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="card bg-base-100/50 backdrop-blur-md border border-base-content/5 shadow-sm overflow-hidden mb-6">
      <div className="card-body p-4 md:p-6">
        {/* Header & Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500/20 to-indigo-500/20 border border-emerald-500/20 flex items-center justify-center">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-5 w-5 text-emerald-400"
                viewBox="0 0 20 20"
                fill="currentColor"
              >
                <path d="M3 3a1 1 0 011-1h5a1 1 0 011 1v6a1 1 0 01-1 1H4a1 1 0 01-1-1V3zm9 0a1 1 0 011-1h3a1 1 0 011 1v3a1 1 0 01-1 1h-3a1 1 0 01-1-1V3zm0 6a1 1 0 011-1h3a1 1 0 011 1v8a1 1 0 01-1 1h-3a1 1 0 01-1-1V9zm-9 3a1 1 0 011-1h5a1 1 0 011 1v5a1 1 0 01-1 1H4a1 1 0 01-1-1v-5z" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold tracking-tight">Asset Allocation Heatmap</h2>
                <span className="badge badge-sm bg-base-200 border-base-content/10 font-mono text-[11px]">
                  {data.length} Assets
                </span>
              </div>
              <p className="text-xs text-base-content/60 font-medium">
                Finviz-style treemap • Tile size = Portfolio weight % • Color = {colorMode === 'pnl' ? 'Unrealized P&L %' : 'Allocation Rank'}
              </p>
            </div>
          </div>

          {/* Toggles: Grouping & Color Mode */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Grouping Toggle */}
            <div className="flex bg-base-200/80 p-1 rounded-xl border border-base-content/5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => handleGroupModeChange('all')}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                  groupMode === 'all'
                    ? 'bg-primary text-primary-content shadow-xs'
                    : 'text-base-content/60 hover:text-base-content'
                }`}
              >
                All Assets
              </button>
              <button
                type="button"
                onClick={() => handleGroupModeChange('sector')}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                  groupMode === 'sector'
                    ? 'bg-primary text-primary-content shadow-xs'
                    : 'text-base-content/60 hover:text-base-content'
                }`}
              >
                By Sector
              </button>
            </div>

            {/* Color Mode Toggle */}
            <div className="flex bg-base-200/80 p-1 rounded-xl border border-base-content/5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => handleColorModeChange('pnl')}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                  colorMode === 'pnl'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-base-content/60 hover:text-base-content'
                }`}
              >
                P&amp;L Heatmap
              </button>
              <button
                type="button"
                onClick={() => handleColorModeChange('weight')}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                  colorMode === 'weight'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-base-content/60 hover:text-base-content'
                }`}
              >
                Palette
              </button>
            </div>
          </div>
        </div>

        {/* Live Finviz Inspector Bar (Updates on Hover) */}
        {activeItem && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 mb-3 rounded-xl bg-base-200/60 border border-base-content/10 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="px-2 py-0.5 rounded-md bg-primary/15 text-primary font-mono font-black text-sm">
                {activeItem.symbol}
              </span>
              <span className="font-semibold text-base-content/90 truncate max-w-[200px] sm:max-w-[280px]">
                {activeItem.name}
              </span>
              <span className="hidden sm:inline-block px-2 py-0.5 rounded-full bg-base-300/80 text-base-content/60 text-[11px] font-medium">
                {activeItem.sector}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-4 font-mono">
              <div>
                <span className="text-base-content/50 mr-1">Weight:</span>
                <span className="font-black text-base-content">
                  {(activeItem.percent * 100).toFixed(2)}%
                </span>
              </div>
              <div>
                <span className="text-base-content/50 mr-1">Value:</span>
                <span className="font-bold text-base-content">
                  {formatUsd(activeItem.value)}
                </span>
              </div>
              {!activeItem.isCash && (
                <>
                  <div className="hidden md:block">
                    <span className="text-base-content/50 mr-1">Avg → Last:</span>
                    <span className="text-base-content/80">
                      ${activeItem.avgCost.toFixed(2)} → ${activeItem.currentPrice.toFixed(2)}
                    </span>
                  </div>
                  <div>
                    <span className="text-base-content/50 mr-1">P&amp;L:</span>
                    <span
                      className={`font-black ${
                        activeItem.pnlPercent > 0
                          ? 'text-emerald-400'
                          : activeItem.pnlPercent < 0
                            ? 'text-rose-400'
                            : 'text-base-content/70'
                      }`}
                    >
                      {formatUsd(activeItem.unrealizedPnl, true)} ({formatPct(activeItem.pnlPercent, true)})
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Main Finviz Squarified Treemap Canvas */}
        <div
          ref={containerRef}
          className="relative w-full h-[380px] sm:h-[440px] rounded-xl bg-[#0d1017] border border-base-content/10 overflow-hidden shadow-inner"
        >
          {groupMode === 'all'
            ? flatRects.map((rect) => renderTile(rect))
            : sectorRects.map((sec) => (
                <React.Fragment key={`sector-${sec.item.name}`}>
                  {/* Sector Outer Frame */}
                  <div
                    style={{
                      left: `${sec.x}px`,
                      top: `${sec.y}px`,
                      width: `${Math.max(0, sec.w)}px`,
                      height: `${Math.max(0, sec.h)}px`,
                    }}
                    className="absolute border border-white/15 bg-black/30 pointer-events-none"
                  >
                    {sec.headerH > 0 && (
                      <div className="h-[22px] px-2 flex items-center justify-between bg-[#161b26] border-b border-white/10 text-[10px] font-mono font-bold uppercase tracking-wider text-slate-300 truncate">
                        <span className="truncate">{sec.item.name}</span>
                        <span className="ml-1 text-slate-400 shrink-0">
                          {(sec.item.percent * 100).toFixed(1)}%
                        </span>
                      </div>
                    )}
                  </div>
                  {/* Sector Child Asset Tiles */}
                  {sec.children.map((childRect) => renderTile(childRect))}
                </React.Fragment>
              ))}
        </div>

        {/* Footer: TradingView Pro P&L Color Scale Legend & Margin Indicator */}
        <div className="flex flex-wrap items-center justify-between gap-3 mt-3 pt-2 text-[11px] text-base-content/60">
          {colorMode === 'pnl' ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold mr-1">P&amp;L Scale:</span>
              {[
                { label: '≤ -25%', bg: '#9f1239', text: '#ffe4e6' },
                { label: '-10%', bg: '#881337', text: '#fecdd3' },
                { label: '-3%', bg: '#701a35', text: '#fda4af' },
                { label: '0% / Cash', bg: '#1e293b', text: '#e2e8f0' },
                { label: '+3%', bg: '#065f46', text: '#6ee7b7' },
                { label: '+10%', bg: '#047857', text: '#a7f3d0' },
                { label: '≥ +25%', bg: '#059669', text: '#ffffff' },
              ].map((step) => (
                <span
                  key={step.label}
                  style={{ backgroundColor: step.bg, color: step.text }}
                  className="px-2 py-0.5 rounded text-[10px] font-mono font-bold border border-white/10"
                >
                  {step.label}
                </span>
              ))}
            </div>
          ) : (
            <div className="font-mono text-xs">
              Total Allocated Gross Value: <strong className="text-base-content">{formatUsd(totalAllocatedValue)}</strong>
            </div>
          )}

          {negativeCashAsset && (
            <div
              className="flex items-center gap-2 px-3 py-1 rounded-lg border border-error/30 bg-error/10 text-error font-mono text-xs font-bold"
              title="Negative cash / margin balance is excluded from positive treemap tile area"
            >
              <span className="w-2 h-2 rounded-full bg-error animate-pulse" />
              <span>
                Margin ({negativeCashAsset.symbol}): {formatUsd(negativeCashAsset.calculatedValue)}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

