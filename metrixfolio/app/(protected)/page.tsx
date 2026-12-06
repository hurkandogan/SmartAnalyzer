'use client';

import { StatCards } from '@/components/dashboard/StatCards';
import { HistoricalPerformance } from '@/components/dashboard/HistoricalPerformance';
import { GoalTable } from '@/components/dashboard/GoalTable';
import { usePortfolio } from '@/hooks/usePortfolio';
import { useIBKRSync } from '@/hooks/useIBKRSync';
import { CategoryCards } from '@/components/dashboard/CategoryCards';
import { AssetAllocationChart } from '@/components/dashboard/AssetAllocationChart';
import { MacroCalendar } from '@/components/dashboard/MacroCalendar';
import { BudgetPulseWidget } from '@/components/dashboard/BudgetPulseWidget';

import { useAuth } from '@/context/AuthProvider';
import { useEffect, useState } from 'react';
import { getUserPreferenceAction, saveUserPreferenceAction } from '@/actions/user';

import { HeatmapTabs } from '@/components/dashboard/HeatmapTabs';
import { AccountSummaryWidget } from '@/components/dashboard/AccountSummaryWidget';

export default function Dashboard() {
  const { user, dataUid } = useAuth();
  const [dashboardCurrency, setDashboardCurrency] = useState<string>('USD');
  const [allocationMode, setAllocationMode] = useState<'classic' | 'guardrails'>('classic');

  useEffect(() => {
    try {
      const savedMode = localStorage.getItem('metrixfolio_allocation_system_mode');
      if (savedMode === 'classic' || savedMode === 'guardrails') {
        setAllocationMode(savedMode);
      }
    } catch {}
    if (user) {
      getUserPreferenceAction(user.uid, 'preferredDashboardCurrency').then((val) => {
        if (val) setDashboardCurrency(val);
      });
    }
    if (dataUid) {
      getUserPreferenceAction(dataUid, 'preferredAllocationSystemMode').then((val) => {
        if (val === 'classic' || val === 'guardrails') {
          setAllocationMode(val);
        }
      });
    }
  }, [user, dataUid]);

  const handleCurrencyChange = async (currency: string) => {
    setDashboardCurrency(currency);
    if (user) {
      await saveUserPreferenceAction(user.uid, 'preferredDashboardCurrency', currency);
    }
  };
  const { portfolio, assets, isLoading, isError, history, mutate } = usePortfolio();
  const { isConfigured, lastSync, isSyncing } = useIBKRSync();

  const lastHistory =
    history && history.length > 0 ? history[history.length - 2] : undefined;

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <span className="loading loading-spinner loading-lg text-primary"></span>
        <p className="ml-4 text-lg">Metrixfolio data is loading...</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div role="alert" className="alert alert-error">
        <span>Portfolio fetch error: {isError.message}</span>
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-6">
        <div className="relative flex flex-col items-center justify-center w-full min-h-[2rem]">
          {isConfigured && (
            <div className="md:absolute right-0 top-1/2 md:-translate-y-1/2 mt-2 md:mt-0">
              <span className="text-xs opacity-50 flex items-center gap-1">
                {isSyncing ? (
                  <><span className="loading loading-spinner loading-xs" /> IBKR syncing…</>
                ) : lastSync ? (
                  <>IBKR · Last sync {lastSync}</>
                ) : null}
              </span>
            </div>
          )}
        </div>
        <div className="flex justify-end items-center w-full -mb-2">
          <div className="flex bg-base-200 p-1 rounded-full shadow-sm">
            {['USD', 'EUR', 'TRY'].map((currency) => (
              <button
                key={currency}
                className={`px-4 py-1.5 text-sm font-bold rounded-full transition-all ${
                  dashboardCurrency === currency 
                    ? 'bg-primary text-primary-content shadow' 
                    : 'text-base-content/60 hover:text-base-content'
                }`}
                onClick={() => handleCurrencyChange(currency)}
              >
                {currency}
              </button>
            ))}
          </div>
        </div>
        
        {allocationMode === 'classic' && portfolio?.categories && (() => {
          const totalTarget = portfolio.categories
            .filter(c => c.type !== 'OPTIONS' && c.id !== 'uncategorized')
            .reduce((sum, c) => sum + (c.target_percentage || 0), 0);
          
          if (totalTarget < 100) {
            return (
              <div role="alert" className="alert alert-warning shadow-sm mt-2">
                <svg xmlns="http://www.w3.org/2000/svg" className="stroke-current shrink-0 h-6 w-6" fill="none" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                <span>Warning: Your total category allocations are currently set to {totalTarget}%. Please adjust them to reach exactly 100%.</span>
              </div>
            );
          }
          return null;
        })()}

        <StatCards
          selectedCurrency={dashboardCurrency}
          totalValue={portfolio?.total_value || 0}
          totalInvested={portfolio?.total_cost || 0}
          totalProfit={portfolio?.total_pnl || 0}
          profitPercentage={portfolio?.pnl_percentage || 0}
          prevTotalValue={lastHistory?.total_market_value}
          prevInvested={lastHistory?.total_cost_basis}
          totals={portfolio?.totals}
        />

        <AccountSummaryWidget selectedCurrency={dashboardCurrency} />

        <HistoricalPerformance
          history={history || []}
          currentTotalValue={portfolio?.total_value || 0}
        />

        <div className="w-full grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 flex flex-col gap-6">
            {portfolio?.categories && (
              <CategoryCards
                selectedCurrency={dashboardCurrency}
                categories={portfolio.categories}
                history={history || []}
                assets={assets}
                totalPortfolioValue={portfolio.total_value}
                allocationMode={allocationMode}
                onAllocationModeChange={setAllocationMode}
                onRefreshPortfolio={() => mutate()}
              />
            )}
          </div>
          <div className="lg:col-span-1 flex flex-col gap-6">
            <MacroCalendar />
            <BudgetPulseWidget />
          </div>
        </div>

        {portfolio?.total_value && assets.length > 0 ? (
          <AssetAllocationChart assets={assets} totalValue={portfolio.total_value} />
        ) : null}

        <HeatmapTabs assets={assets} />

        <div className="w-full">
          <GoalTable selectedCurrency={dashboardCurrency} currentValue={portfolio?.total_value || 0} />
        </div>
      </div>
    </>
  );
}
