import React from 'react';
import { unstable_cache } from 'next/cache';
import {
  getAnalysisCandidatesAction,
  getCryptoDashboardAction,
  getDroppedAnalysesAction,
  getMarketStatusAction,
} from '@/actions/analysis';
import AnalysisView from './components/AnalysisView';

export const dynamic = 'force-dynamic';

const getCachedAnalysisPageData = unstable_cache(
  async () => {
    const [assets, dropped, marketStatus, cryptoDashboard] = await Promise.all([
      getAnalysisCandidatesAction(),
      getDroppedAnalysesAction(),
      getMarketStatusAction(),
      getCryptoDashboardAction(),
    ]);
    return { assets, dropped, marketStatus, cryptoDashboard };
  },
  ['analysis-page-data-v1'],
  { revalidate: 60 },
);

export default async function AnalysisPage() {
  const { assets, dropped, marketStatus, cryptoDashboard } =
    await getCachedAnalysisPageData();

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-[1600px] mb-24">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-5">
        <div>
          <h1 className="text-2xl md:text-3xl font-black mb-1 flex items-center gap-3">
            Analysis &amp; Swing Desk
          </h1>
          <p className="opacity-70 max-w-3xl text-xs md:text-sm">
            Live market regime &amp; options cockpit, active Qullamaggie &amp; Early Surf setups, portfolio risk budget gauge, and trade execution tracker.
          </p>
        </div>

        {/* Bot Schedule Info */}
        <div className="flex flex-wrap gap-2 text-xs opacity-60 font-mono shrink-0">
          <div className="bg-base-200 px-3 py-1.5 rounded-lg border border-base-300">
            🛡️ <span className="font-bold">Guardian:</span> 60s (US Hours)
          </div>
          <div className="bg-base-200 px-3 py-1.5 rounded-lg border border-base-300">
            🚦 <span className="font-bold">Market Pulse:</span> Every 30m (Mon-Fri)
          </div>
          <div className="bg-base-200 px-3 py-1.5 rounded-lg border border-base-300">
            🪙 <span className="font-bold">Crypto:</span> Every 30m (24/7)
          </div>
          <div className="bg-base-200 px-3 py-1.5 rounded-lg border border-base-300">
            🤖 <span className="font-bold">Data Miner:</span> 03:00 (Mon-Fri)
          </div>
          <div className="bg-base-200 px-3 py-1.5 rounded-lg border border-base-300">
            ⚙️ <span className="font-bold">Analysis Bot:</span> 08:00 (Mon-Fri)
          </div>
        </div>
      </div>

      <AnalysisView
        initialAssets={assets}
        initialDropped={dropped}
        initialMarketStatus={marketStatus}
        initialCrypto={cryptoDashboard}
      />
    </div>
  );
}
