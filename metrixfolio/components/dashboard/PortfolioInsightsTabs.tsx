'use client';

import { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';

const ChartLoader = () => (
  <div className="flex items-center justify-center py-20">
    <span className="loading loading-spinner loading-md text-primary" />
  </div>
);

const DistributionHeatmap = dynamic(() => import('./DistributionHeatmap'), {
  ssr: false,
  loading: ChartLoader,
});
const AssetAllocationChart = dynamic(
  () => import('./AssetAllocationChart').then((m) => m.AssetAllocationChart),
  { ssr: false, loading: ChartLoader },
);
const GoalTable = dynamic(
  () => import('./GoalTable').then((m) => m.GoalTable),
  { ssr: false, loading: ChartLoader },
);

type InsightsTab = 'heatmap' | 'allocation' | 'growth';

interface PortfolioInsightsTabsProps {
  assets: any[];
  totalValue: number;
  selectedCurrency: string;
}

export function PortfolioInsightsTabs({
  assets,
  totalValue,
  selectedCurrency,
}: PortfolioInsightsTabsProps) {
  const [activeTab, setActiveTab] = useState<InsightsTab>('heatmap');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('dashboard_insights_tab');
      if (saved === 'heatmap' || saved === 'allocation' || saved === 'growth') {
        setActiveTab(saved);
      }
    } catch {}
    setMounted(true);
  }, []);

  const handleTabChange = (tab: InsightsTab) => {
    setActiveTab(tab);
    try {
      localStorage.setItem('dashboard_insights_tab', tab);
    } catch {}
  };

  if (!mounted) return null;

  return (
    <div className="w-full card bg-base-100/70 border border-base-content/5 shadow-xl">
      <div className="card-body p-4 md:p-5 gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-base-content/10 pb-3">
          <div>
            <h2 className="font-extrabold text-base md:text-lg flex items-center gap-2">
              <span>📊</span>
              <span>Portfolio Insights</span>
            </h2>
            <p className="text-xs opacity-60">
              Visual breakdown of your holdings, sector exposure, and long-term growth targets
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 bg-base-200 p-1 rounded-xl border border-base-300">
            <button
              type="button"
              onClick={() => handleTabChange('heatmap')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'heatmap'
                  ? 'bg-primary text-primary-content shadow-sm'
                  : 'opacity-70 hover:opacity-100'
              }`}
            >
              <span>🔥</span>
              <span>Heatmap</span>
            </button>

            <button
              type="button"
              onClick={() => handleTabChange('allocation')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'allocation'
                  ? 'bg-primary text-primary-content shadow-sm'
                  : 'opacity-70 hover:opacity-100'
              }`}
            >
              <span>🥧</span>
              <span>Sector Allocation</span>
            </button>

            <button
              type="button"
              onClick={() => handleTabChange('growth')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'growth'
                  ? 'bg-primary text-primary-content shadow-sm'
                  : 'opacity-70 hover:opacity-100'
              }`}
            >
              <span>🎯</span>
              <span>Growth Table</span>
            </button>
          </div>
        </div>

        <div className="min-h-[540px]">
          {activeTab === 'heatmap' &&
            (totalValue > 0 && assets.length > 0 ? (
              <AssetAllocationChart assets={assets} totalValue={totalValue} />
            ) : (
              <div className="py-10 text-center text-sm opacity-60">
                No portfolio holdings available for heatmap.
              </div>
            ))}

          {activeTab === 'allocation' && <DistributionHeatmap assets={assets} />}

          {activeTab === 'growth' && (
            <GoalTable selectedCurrency={selectedCurrency} currentValue={totalValue} />
          )}
        </div>
      </div>
    </div>
  );
}
