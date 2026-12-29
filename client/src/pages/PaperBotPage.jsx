import React, { useState, useEffect, useCallback } from 'react';
import {
  Bot,
  Play,
  Pause,
  RefreshCw,
  RotateCcw,
  PlusCircle,
  TrendingUp,
  TrendingDown,
  Shield,
  Activity,
  XCircle,
  Zap,
  ExternalLink,
} from 'lucide-react';

function fmtUsd(val) {
  const n = Number(val || 0);
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtSignedUsd(val) {
  const n = Number(val || 0);
  const sign = n > 0 ? '+' : n < 0 ? '-' : '';
  return `${sign}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtPct(val, digits = 2) {
  const n = Number(val || 0);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(digits)}%`;
}

function EquityCurve({ history, initialCapital }) {
  if (!history || history.length < 2) {
    return (
      <div className="h-36 flex items-center justify-center text-xs text-white/40 border border-white/5 rounded-xl bg-black/30">
        Günlük kapanış verileri biriktikçe Equity Eğrisi burada çizilecek (Başlangıç: {fmtUsd(initialCapital)}).
      </div>
    );
  }

  const values = history.map((h) => Number(h.equity || initialCapital));
  const minVal = Math.min(...values, initialCapital) * 0.995;
  const maxVal = Math.max(...values, initialCapital) * 1.005;
  const span = Math.max(1, maxVal - minVal);
  const w = 600;
  const h = 130;

  const points = values.map((v, idx) => {
    const x = (idx / Math.max(1, values.length - 1)) * (w - 20) + 10;
    const y = h - 14 - ((v - minVal) / span) * (h - 28);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const lastVal = values[values.length - 1];
  const isUp = lastVal >= initialCapital;
  const stroke = isUp ? '#34d399' : '#fb7185';
  const baseY = h - 14 - ((initialCapital - minVal) / span) * (h - 28);

  return (
    <div className="rounded-xl border border-white/10 bg-black/30 p-3">
      <div className="flex items-center justify-between text-[11px] text-white/50 mb-1.5 font-mono">
        <span>Equity Eğrisi ({history.length} gün)</span>
        <span>
          Min: {fmtUsd(Math.min(...values))} • Max: {fmtUsd(Math.max(...values))}
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-32 overflow-visible">
        <line
          x1="10"
          y1={baseY}
          x2={w - 10}
          y2={baseY}
          stroke="rgba(255,255,255,0.18)"
          strokeDasharray="4 4"
        />
        <polyline
          fill="none"
          stroke={stroke}
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={points.join(' ')}
        />
      </svg>
    </div>
  );
}

export default function PaperBotPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState('pool'); // 'pool' | 'closed' | 'log'
  const [capitalInput, setCapitalInput] = useState('1000');
  const [addCashInput, setAddCashInput] = useState('500');
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const fetchDashboard = useCallback(async () => {
    try {
      const res = await fetch('/api/paper-bot', { cache: 'no-store' });
      const json = await res.json();
      if (!json.error) {
        setData(json);
        setCapitalInput(String(json.state?.config?.initialCapital || 1000));
      }
    } catch (err) {
      console.error('Failed to load paper bot:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
    const timer = setInterval(fetchDashboard, 30000);
    return () => clearInterval(timer);
  }, [fetchDashboard]);

  const handleToggleBot = async () => {
    if (!data || busy) return;
    setBusy(true);
    try {
      const nextEnabled = !data.state.config.enabled;
      const res = await fetch('/api/paper-bot/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      if (res.ok) {
        showToast(nextEnabled ? 'Paper Bot aktif edildi!' : 'Paper Bot duraklatıldı.');
        await fetchDashboard();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleScanNow = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/paper-bot/scan-now', { method: 'POST' });
      const json = await res.json();
      if (json.success) {
        setData(json.dashboard);
        showToast(
          `Tarama tamamlandı: ${json.scan?.scanned ?? 0} aday tarandı, ${json.scan?.bought ?? 0} yeni alım.`
        );
      } else {
        showToast(json.error || 'Tarama hatası', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddCash = async () => {
    const delta = Number(addCashInput);
    if (!Number.isFinite(delta) || delta === 0 || busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/paper-bot/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ addCash: delta }),
      });
      if (res.ok) {
        showToast(`Kasaya ${fmtSignedUsd(delta)} eklendi!`);
        await fetchDashboard();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    const cap = Math.max(100, Number(capitalInput) || 1000);
    if (!window.confirm(`Simülasyon sıfırlanıp $${cap} başlangıç kasasıyla yeniden başlatılsın mı?`)) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/paper-bot/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reset: true, initialCapital: cap }),
      });
      if (res.ok) {
        showToast(`Simülasyon $${cap} ile sıfırlandı!`);
        await fetchDashboard();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleManualClose = async (symbol) => {
    if (!window.confirm(`${symbol} sanal pozisyonu canlı fiyattan kapatılsın mı?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/paper-bot/close/${symbol}`, { method: 'POST' });
      const json = await res.json();
      if (json.success) {
        setData(json.dashboard);
        showToast(`${symbol} kapatıldı (${fmtSignedUsd(json.exec?.tradePnlUsd)}).`);
      }
    } finally {
      setBusy(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="w-full py-20 text-center text-white/50 text-sm">
        Paper Bot yükleniyor...
      </div>
    );
  }

  const { state, stats, regime, analytics, candidatePoolCount, candidatesPreview, nyTime } = data;
  const enabled = Boolean(state.config.enabled);
  const regimeLight = regime?.light || 'yellow';
  const regimeCfg = state.config.regimes?.[regimeLight] || state.config.regimes.yellow;

  const regimeBadgeCls =
    regimeLight === 'green'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
      : regimeLight === 'red'
        ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
        : 'bg-amber-500/15 text-amber-300 border-amber-500/40';

  return (
    <div className="w-full space-y-6">
      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl text-xs font-bold shadow-2xl border ${
            toast.type === 'error'
              ? 'bg-rose-950/90 border-rose-500/40 text-rose-200'
              : 'bg-indigo-950/90 border-indigo-400/40 text-indigo-100'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-3xl font-extrabold tracking-tight flex items-center gap-2.5">
              <Bot className="w-8 h-8 text-emerald-400" />
              <span>Autonomous Paper Bot</span>
            </h2>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                enabled
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-white/10 text-white/60 border-white/15'
              }`}
            >
              {enabled ? '● AKTİF' : '❚❚ DURAKLATILDI'}
            </span>
            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${regimeBadgeCls}`}>
              Piyasa: {regimeLight.toUpperCase()} (Max {regimeCfg.maxPositions} poz • %{regimeCfg.riskPct} risk)
            </span>
          </div>
          <p className="text-xs text-white/50">
            %100 yerel simülasyon (sıfır IBKR / sıfır Metrixfolio sync) • Sadece özel Telegram DM bildirimli • Slippage %{state.config.slippagePct} + Komisyon %{state.config.commissionPct} • NY Saat: {String(nyTime?.hour ?? 0).padStart(2, '0')}:{String(nyTime?.minute ?? 0).padStart(2, '0')} ({nyTime?.isMarketOpen ? 'Piyasa Açık' : 'Piyasa Kapalı'})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleBot}
            disabled={busy}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-all cursor-pointer ${
              enabled
                ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/35'
                : 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border-emerald-500/40'
            }`}
          >
            {enabled ? <Pause size={14} /> : <Play size={14} />}
            <span>{enabled ? 'Duraklat' : 'Başlat'}</span>
          </button>

          <button
            type="button"
            onClick={handleScanNow}
            disabled={busy}
            className="px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white shadow cursor-pointer disabled:opacity-50"
          >
            <Zap size={14} />
            <span>Şimdi Tara</span>
          </button>

          <button
            type="button"
            onClick={fetchDashboard}
            disabled={busy}
            className="px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 bg-white/5 hover:bg-white/10 border border-white/10 cursor-pointer"
          >
            <RefreshCw size={14} className={busy ? 'animate-spin' : ''} />
            <span>Yenile</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="text-[11px] uppercase tracking-wider text-white/50 font-bold">Toplam Kasa</div>
          <div className="text-2xl font-mono font-black mt-1">{fmtUsd(stats.equity)}</div>
          <div className="text-[11px] text-white/45 font-mono mt-0.5">
            Başlangıç: {fmtUsd(stats.initialCapital)}
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="text-[11px] uppercase tracking-wider text-white/50 font-bold">Toplam Getiri</div>
          <div
            className={`text-2xl font-mono font-black mt-1 ${
              stats.totalPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {fmtPct(stats.totalReturnPct)}
          </div>
          <div className="text-[11px] text-white/55 font-mono mt-0.5">
            {fmtSignedUsd(stats.totalPnl)}
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="text-[11px] uppercase tracking-wider text-white/50 font-bold">Nakit / Yatırılan</div>
          <div className="text-2xl font-mono font-black mt-1 text-sky-300">{fmtUsd(stats.cash)}</div>
          <div className="text-[11px] text-white/45 font-mono mt-0.5">
            Hissede: {fmtUsd(stats.invested)} ({stats.openCount}/{regimeCfg.maxPositions})
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="text-[11px] uppercase tracking-wider text-white/50 font-bold">Win Rate</div>
          <div className="text-2xl font-mono font-black mt-1">{stats.winRate}%</div>
          <div className="text-[11px] text-white/45 font-mono mt-0.5">
            {stats.wins}W / {stats.losses}L ({stats.totalTrades} işlem)
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="text-[11px] uppercase tracking-wider text-white/50 font-bold">Profit Factor</div>
          <div className="text-2xl font-mono font-black mt-1 text-indigo-300">
            {stats.profitFactor}
          </div>
          <div className="text-[11px] text-white/45 font-mono mt-0.5">
            Ort: {fmtPct(stats.avgWinPct, 1)} / {fmtPct(stats.avgLossPct, 1)}
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="text-[11px] uppercase tracking-wider text-white/50 font-bold">Max Drawdown</div>
          <div className="text-2xl font-mono font-black mt-1 text-rose-400">
            {fmtPct(stats.maxDrawdownPct)}
          </div>
          <div className="text-[11px] text-white/45 font-mono mt-0.5">
            Güncel DD: {fmtPct(stats.currentDrawdownPct)}
          </div>
        </div>
      </div>

      {/* Capital Controls + Equity Curve */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <EquityCurve history={state.equityHistory} initialCapital={stats.initialCapital} />
        </div>

        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="text-xs font-extrabold uppercase tracking-wider text-white/70 mb-2">
              Sermaye Yönetimi (Bota Ne Kadar Verelim?)
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={addCashInput}
                onChange={(e) => setAddCashInput(e.target.value)}
                className="w-24 px-2.5 py-1.5 rounded-lg bg-black/50 border border-white/15 text-xs font-mono"
                placeholder="500"
              />
              <button
                type="button"
                onClick={handleAddCash}
                disabled={busy}
                className="flex-1 px-3 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/35 text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <PlusCircle size={13} />
                <span>Nakit Ekle ($)</span>
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-white/10">
            <div className="text-[11px] text-white/50 mb-1.5">Sıfırdan Başlat (Yeni Kasa $)</div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={capitalInput}
                onChange={(e) => setCapitalInput(e.target.value)}
                className="w-24 px-2.5 py-1.5 rounded-lg bg-black/50 border border-white/15 text-xs font-mono"
                placeholder="1000"
              />
              <button
                type="button"
                onClick={handleReset}
                disabled={busy}
                className="flex-1 px-3 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/35 text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw size={13} />
                <span>Sıfırla</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Open Positions */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold uppercase tracking-wider flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" />
            <span>Açık Sanal Pozisyonlar ({state.positions.length})</span>
          </h3>
          <span className="text-[11px] font-mono text-white/45">
            Son kontrol: {state.lastMonitorAt ? new Date(state.lastMonitorAt).toLocaleTimeString('tr-TR') : '—'}
          </span>
        </div>

        {state.positions.length === 0 ? (
          <div className="py-8 text-center text-xs text-white/45 border border-dashed border-white/10 rounded-xl">
            Şu an açık pozisyon yok — bot ABD seansında (`15:45 – 21:45 TR`) her 5 dakikada bir A+/A kırılımlarını tarar.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-wider text-white/45 border-b border-white/10">
                  <th className="py-2 px-2">Hisse</th>
                  <th className="py-2 px-2 text-right">Giriş</th>
                  <th className="py-2 px-2 text-right">Canlı</th>
                  <th className="py-2 px-2 text-right">Adet / Değer</th>
                  <th className="py-2 px-2 text-right">Stop / Durum</th>
                  <th className="py-2 px-2 text-right">Canlı P/L</th>
                  <th className="py-2 px-2 text-right">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {state.positions.map((p) => {
                  const val = Number(p.shares || 0) * Number(p.livePrice || p.entryPrice || 0);
                  const isPos = (p.livePnl || 0) >= 0;
                  return (
                    <tr key={p.id} className="border-b border-white/5 hover:bg-white/[0.03]">
                      <td className="py-2.5 px-2">
                        <div className="flex items-center gap-1.5 font-black">
                          <span>{p.symbol}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            {p.tier}
                          </span>
                          <a
                            href={`https://www.tradingview.com/chart/?symbol=${p.symbol}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-white/35 hover:text-white"
                          >
                            <ExternalLink size={12} />
                          </a>
                        </div>
                        <div className="text-[10px] text-white/45">
                          {p.sector} • {p.entryDate}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono">{fmtUsd(p.entryPrice)}</td>
                      <td className="py-2.5 px-2 text-right font-mono font-bold">
                        {fmtUsd(p.livePrice || p.entryPrice)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono">
                        <div>{fmtUsd(val)}</div>
                        <div className="text-[10px] text-white/45">{Number(p.shares).toFixed(3)} sh</div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono">
                        <div className="text-rose-300 font-bold">{fmtUsd(p.stopPrice)}</div>
                        <div className="flex items-center justify-end gap-1 mt-0.5">
                          {p.breakevenArmed && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                              🛡️ FREE ROLL
                            </span>
                          )}
                          {p.partialTaken && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 font-bold">
                              1/3 ALINDI
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className={`py-2.5 px-2 text-right font-mono font-bold ${
                          isPos ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        <div>{fmtSignedUsd(p.livePnl)}</div>
                        <div className="text-[10px]">{fmtPct(p.livePnlPct, 1)}</div>
                      </td>
                      <td className="py-2.5 px-2 text-right">
                        <button
                          type="button"
                          onClick={() => handleManualClose(p.symbol)}
                          disabled={busy}
                          className="px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle size={12} />
                          <span>Kapat</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Bottom 3 Tabs: Candidate Pool / Closed Trades / Decision Log */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-3">
          <button
            type="button"
            onClick={() => setActiveSubTab('pool')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
              activeSubTab === 'pool' ? 'bg-indigo-600 text-white' : 'bg-white/5 text-white/60 hover:text-white'
            }`}
          >
            🎯 Kovaladığı A+/A Adayları ({candidatePoolCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('closed')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
              activeSubTab === 'closed' ? 'bg-indigo-600 text-white' : 'bg-white/5 text-white/60 hover:text-white'
            }`}
          >
            📜 Kapalı İşlemler ({state.closedTrades.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('log')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
              activeSubTab === 'log' ? 'bg-indigo-600 text-white' : 'bg-white/5 text-white/60 hover:text-white'
            }`}
          >
            🧠 Bot Karar Günlüğü ({state.decisionLog.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('analytics')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
              activeSubTab === 'analytics' ? 'bg-emerald-600 text-white' : 'bg-white/5 text-white/60 hover:text-white'
            }`}
          >
            📊 Quant Analiz (Postgres • {analytics?.counts?.total_events ?? 0} kayıt)
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('rules')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
              activeSubTab === 'rules' ? 'bg-amber-500 text-slate-950' : 'bg-white/5 text-white/60 hover:text-white'
            }`}
          >
            ⚙️ Kurallar &amp; Filtreler
          </button>
        </div>

        {activeSubTab === 'pool' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-wider text-white/45 border-b border-white/10">
                  <th className="py-2 px-2">Hisse</th>
                  <th className="py-2 px-2">Tier / Skor</th>
                  <th className="py-2 px-2">Sektör</th>
                  <th className="py-2 px-2 text-right">EMA10</th>
                  <th className="py-2 px-2 text-right">EMA20</th>
                  <th className="py-2 px-2 text-right">Pivot</th>
                  <th className="py-2 px-2 text-right">Önerilen Stop</th>
                </tr>
              </thead>
              <tbody>
                {(candidatesPreview || []).map((c) => (
                  <tr key={c.symbol} className="border-b border-white/5 hover:bg-white/[0.03]">
                    <td className="py-2 px-2 font-black">{c.symbol}</td>
                    <td className="py-2 px-2">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-black border ${
                          c.tier === 'A+'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                            : 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                        }`}
                      >
                        {c.tier} {c.score}
                      </span>
                    </td>
                    <td className="py-2 px-2 text-white/65">{c.sector}</td>
                    <td className="py-2 px-2 text-right font-mono">{c.ema10 ? fmtUsd(c.ema10) : '—'}</td>
                    <td className="py-2 px-2 text-right font-mono">{c.ema20 ? fmtUsd(c.ema20) : '—'}</td>
                    <td className="py-2 px-2 text-right font-mono">{c.pivotHigh ? fmtUsd(c.pivotHigh) : '—'}</td>
                    <td className="py-2 px-2 text-right font-mono text-rose-300">
                      {c.suggestedStop ? fmtUsd(c.suggestedStop) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeSubTab === 'closed' && (
          state.closedTrades.length === 0 ? (
            <div className="py-8 text-center text-xs text-white/45">Henüz kapanmış işlem yok.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-[10px] uppercase tracking-wider text-white/45 border-b border-white/10">
                    <th className="py-2 px-2">Hisse</th>
                    <th className="py-2 px-2">Tarih (Giriş → Çıkış)</th>
                    <th className="py-2 px-2 text-right">Fiyat</th>
                    <th className="py-2 px-2 text-right">P/L</th>
                    <th className="py-2 px-2 text-right">R</th>
                    <th className="py-2 px-2 text-right">Çıkış Sebebi</th>
                  </tr>
                </thead>
                <tbody>
                  {state.closedTrades.map((t) => (
                    <tr key={t.id} className="border-b border-white/5">
                      <td className="py-2 px-2 font-black">
                        {t.symbol} <span className="text-[10px] text-white/45">[{t.tier}]</span>
                      </td>
                      <td className="py-2 px-2 font-mono text-white/65">
                        {t.entryDate} → {t.exitDate} ({t.holdDays}g)
                      </td>
                      <td className="py-2 px-2 text-right font-mono">
                        {fmtUsd(t.entryPrice)} → {fmtUsd(t.exitPrice)}
                      </td>
                      <td
                        className={`py-2 px-2 text-right font-mono font-bold ${
                          t.pnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {fmtSignedUsd(t.pnlUsd)} ({fmtPct(t.pnlPct, 1)})
                      </td>
                      <td className="py-2 px-2 text-right font-mono">{t.rMultiple}R</td>
                      <td className="py-2 px-2 text-right text-[11px] text-white/65">{t.exitReason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {activeSubTab === 'log' && (
          state.decisionLog.length === 0 ? (
            <div className="py-8 text-center text-xs text-white/45">Henüz karar kaydı yok.</div>
          ) : (
            <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
              {state.decisionLog.map((d, idx) => (
                <div
                  key={`${d.ts}-${idx}`}
                  className="flex items-start justify-between gap-3 px-3 py-2 rounded-lg bg-black/30 border border-white/5 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-black shrink-0 ${
                        d.action === 'BUY'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : d.action === 'PARTIAL_TRIM'
                            ? 'bg-amber-500/20 text-amber-300'
                            : d.action === 'STOP_LOSS' || d.action === 'EMA10_EXIT'
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-white/10 text-white/60'
                      }`}
                    >
                      {d.action}
                    </span>
                    <span className="font-bold shrink-0">{d.symbol}</span>
                    <span className="text-white/70 truncate">{d.detail}</span>
                  </div>
                  <span className="text-[10px] font-mono text-white/40 shrink-0">
                    {new Date(d.ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          )
        )}

        {activeSubTab === 'analytics' && (
          <div className="space-y-4">
            {/* DB Status & MFE/MAE Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                <div className="text-[10px] uppercase tracking-wider text-white/45 font-bold">
                  Postgres Kayıtları
                </div>
                <div className="text-lg font-mono font-black mt-1 text-emerald-300">
                  {analytics?.counts?.total_trades ?? 0} işlem
                </div>
                <div className="text-[10px] text-white/45 font-mono">
                  {analytics?.counts?.total_events ?? 0} olay ({analytics?.counts?.total_skips ?? 0} skip) • {analytics?.counts?.total_days ?? 0} gün
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                <div className="text-[10px] uppercase tracking-wider text-white/45 font-bold">
                  Ort. MFE (Max Kâr)
                </div>
                <div className="text-lg font-mono font-black mt-1 text-emerald-400">
                  {analytics?.mfeMae?.avg_mfe_pct != null ? fmtPct(analytics.mfeMae.avg_mfe_pct) : '—'}
                </div>
                <div className="text-[10px] text-white/45 font-mono">
                  Kazanan MFE: {analytics?.mfeMae?.avg_win_mfe_pct != null ? fmtPct(analytics.mfeMae.avg_win_mfe_pct) : '—'}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                <div className="text-[10px] uppercase tracking-wider text-white/45 font-bold">
                  Ort. MAE (Max Zarar)
                </div>
                <div className="text-lg font-mono font-black mt-1 text-rose-400">
                  {analytics?.mfeMae?.avg_mae_pct != null ? fmtPct(analytics.mfeMae.avg_mae_pct) : '—'}
                </div>
                <div className="text-[10px] text-white/45 font-mono">
                  Kaybeden MAE: {analytics?.mfeMae?.avg_loss_mae_pct != null ? fmtPct(analytics.mfeMae.avg_loss_mae_pct) : '—'}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                <div className="text-[10px] uppercase tracking-wider text-white/45 font-bold">
                  Ort. R / Tutma Süresi
                </div>
                <div className="text-lg font-mono font-black mt-1 text-indigo-300">
                  {analytics?.mfeMae?.avg_r_multiple != null ? `${analytics.mfeMae.avg_r_multiple}R` : '—'}
                </div>
                <div className="text-[10px] text-white/45 font-mono">
                  Ort. {analytics?.mfeMae?.avg_hold_days ?? '—'} iş günü
                </div>
              </div>
            </div>

            {/* Breakdowns: Tier + Regime + Exit Reason + Skip Gates */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Tier & Regime */}
              <div className="rounded-xl border border-white/10 bg-black/25 p-3.5 space-y-3">
                <div className="text-xs font-extrabold uppercase tracking-wider text-white/70">
                  Tier (A+ vs A) &amp; Piyasa Rejimi Performansı
                </div>
                {(!analytics?.byTier?.length && !analytics?.byRegime?.length) ? (
                  <div className="text-xs text-white/40 py-4 text-center">
                    İlk kapanan işlemlerden sonra Tier &amp; Rejim kırılımı burada oluşacak.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {analytics?.byTier?.length > 0 && (
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-[10px] text-white/45 border-b border-white/10">
                            <th className="py-1 text-left">Tier</th>
                            <th className="py-1 text-right">İşlem</th>
                            <th className="py-1 text-right">Win%</th>
                            <th className="py-1 text-right">Ort%</th>
                            <th className="py-1 text-right">MFE/MAE</th>
                            <th className="py-1 text-right">Net P/L</th>
                          </tr>
                        </thead>
                        <tbody>
                          {analytics.byTier.map((r) => (
                            <tr key={r.label} className="border-b border-white/5 font-mono">
                              <td className="py-1.5 font-bold">{r.label}</td>
                              <td className="py-1.5 text-right">{r.trades}</td>
                              <td className="py-1.5 text-right">{r.win_rate ?? 0}%</td>
                              <td className="py-1.5 text-right">{fmtPct(r.avg_pnl_pct, 1)}</td>
                              <td className="py-1.5 text-right text-[10px] text-white/60">
                                {fmtPct(r.avg_mfe_pct, 1)} / {fmtPct(r.avg_mae_pct, 1)}
                              </td>
                              <td className={`py-1.5 text-right font-bold ${Number(r.total_pnl) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {fmtSignedUsd(r.total_pnl)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {analytics?.byRegime?.length > 0 && (
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-[10px] text-white/45 border-b border-white/10">
                            <th className="py-1 text-left">Rejim</th>
                            <th className="py-1 text-right">İşlem</th>
                            <th className="py-1 text-right">Win%</th>
                            <th className="py-1 text-right">Ort%</th>
                            <th className="py-1 text-right">Net P/L</th>
                          </tr>
                        </thead>
                        <tbody>
                          {analytics.byRegime.map((r) => (
                            <tr key={r.label} className="border-b border-white/5 font-mono">
                              <td className="py-1.5 font-bold">{r.label}</td>
                              <td className="py-1.5 text-right">{r.trades}</td>
                              <td className="py-1.5 text-right">{r.win_rate ?? 0}%</td>
                              <td className="py-1.5 text-right">{fmtPct(r.avg_pnl_pct, 1)}</td>
                              <td className={`py-1.5 text-right font-bold ${Number(r.total_pnl) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {fmtSignedUsd(r.total_pnl)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </div>

              {/* Exit Reasons & Top Skip Gates */}
              <div className="rounded-xl border border-white/10 bg-black/25 p-3.5 space-y-3">
                <div className="text-xs font-extrabold uppercase tracking-wider text-white/70">
                  Çıkış Sebepleri &amp; En Çok Eleme Yapan Filtreler
                </div>
                {analytics?.byExitReason?.length > 0 && (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-[10px] text-white/45 border-b border-white/10">
                        <th className="py-1 text-left">Çıkış Sebebi</th>
                        <th className="py-1 text-right">Adet</th>
                        <th className="py-1 text-right">Ort%</th>
                        <th className="py-1 text-right">Net P/L</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.byExitReason.map((r) => (
                        <tr key={r.label} className="border-b border-white/5 font-mono">
                          <td className="py-1.5 font-bold">{r.label}</td>
                          <td className="py-1.5 text-right">{r.trades}</td>
                          <td className="py-1.5 text-right">{fmtPct(r.avg_pnl_pct, 1)}</td>
                          <td className={`py-1.5 text-right font-bold ${Number(r.total_pnl) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {fmtSignedUsd(r.total_pnl)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                <div>
                  <div className="text-[10px] uppercase tracking-wider text-white/45 font-bold mb-1.5">
                    Pas Geçme (SKIP) Filtre İstatistikleri
                  </div>
                  {!analytics?.topSkipGates?.length ? (
                    <div className="text-xs text-white/40 py-2">
                      Seans açıldığında elenen adayların filtre dağılımı burada birikecek.
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {analytics.topSkipGates.map((g) => (
                        <div key={g.gate} className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded bg-white/[0.03]">
                          <span className="text-white/75 truncate">{g.gate}</span>
                          <span className="font-mono font-bold text-amber-300 shrink-0">{g.count}×</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeSubTab === 'rules' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
            {/* 1. 5 Entry Gates */}
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-4 space-y-2.5">
              <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                1. Alım Filtreleri (EMA10 Pullback Motoru — v2.0)
              </div>
              <p className="text-[11px] text-white/55">
                Bot sadece aktif <strong>Qullamaggie A+ ve A</strong> ($15+) liderlerini <strong>16:30–21:45 CET</strong> arası her <strong>5 dk</strong> tarar. Tavandan kovalamak yerine <strong>EMA10 geri çekilmesinden</strong> alır:
              </p>
              <ul className="space-y-2 text-[11px] text-white/80">
                <li className="p-2 rounded-lg bg-black/30 border border-white/5">
                  <strong className="text-emerald-300">1) SYRE &amp; Fiyat Koruması:</strong> Fiyat <code>≥ $15</code> ve canlı olarak <code>EMA10</code>, <code>EMA20</code>, <code>SMA50</code> üstünde olmalı.
                </li>
                <li className="p-2 rounded-lg bg-black/30 border border-emerald-500/25">
                  <strong className="text-emerald-300">2) EMA10 Geri Çekilme Bölgesi (v2.0):</strong> Canlı fiyat <code>EMA10</code>&apos;dan en fazla <code>+%3.0</code> uzakta olmalı (tavanda kırılım kovalamaz!).
                </li>
                <li className="p-2 rounded-lg bg-black/30 border border-emerald-500/25">
                  <strong className="text-emerald-300">3) Destekten Tepki (v2.0):</strong> Düşen bıçak olmaması için gün içi aralığın üst yarısında tutunmalı (<code>Range ≥ %50</code>).
                </li>
                <li className="p-2 rounded-lg bg-black/30 border border-white/5">
                  <strong className="text-emerald-300">4) Hacim Tabanı:</strong> Sakin geri çekilmelere izin verilir, sadece ölü tahtalar elenir (<code>Projected RVOL ≥ 0.70x</code>).
                </li>
                <li className="p-2 rounded-lg bg-black/30 border border-white/5">
                  <strong className="text-emerald-300">5) Earnings &amp; Sektör Limiti:</strong> Earnings&apos;e en az <code>5 gün</code> olmalı; aynı sektörden en fazla <code>{state.config.maxPerSector}</code> açık pozisyon.
                </li>
                <li className="p-2 rounded-lg bg-black/30 border border-emerald-500/25">
                  <strong className="text-emerald-300">6) Sektör Sağlığı (v1.2):</strong> Hissenin bağlı olduğu Sektör ETF&apos;i (<code>XBI</code>, <code>XLK</code>, <code>SMH</code> vb.) <code>WEAK / LAGGING / RED</code> durumundaysa alım bloklanır; <code>LEADING / IMPROVING / NEUTRAL</code> sektörler serbest.
                </li>
                <li className="p-2 rounded-lg bg-black/30 border border-emerald-500/25">
                  <strong className="text-emerald-300">7) Anti-Squat Teyit (v1.1):</strong> İlk 6 şart <strong>2 ardışık 5 dk taramada</strong> (5+ dk arayla) üst üste sağlanmalı — tek dakikalık sahte açılış iğnesine atlamaz!
                </li>
              </ul>
            </div>

            {/* 2. Exit & Position Management */}
            <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.04] p-4 space-y-2.5">
              <div className="text-xs font-extrabold uppercase tracking-wider text-rose-300">
                2. Çıkış &amp; Pozisyon Yönetimi (Her 60 sn)
              </div>
              <p className="text-[11px] text-white/55">
                Açık pozisyonlar <strong>15:30–22:00 CET</strong> arası her dakika canlı fiyatla izlenir:
              </p>
              <ul className="space-y-2 text-[11px] text-white/80">
                <li className="p-2 rounded-lg bg-black/30 border border-white/5">
                  <strong className="text-rose-300">🛑 İlk Stop (Anlık):</strong> Girişte <code>min(Günün Dibi LoD, Sistem Stopu)</code> seçilir, <code>-%3</code> ile <code>-%7</code> arasına sabitlenir. Altına inerse anında kapatır.
                </li>
                <li className="p-2 rounded-lg bg-black/30 border border-white/5">
                  <strong className="text-amber-300">💰 1/3 Kâr Al + Free Roll:</strong> Pozisyon <code>3+ iş günü</code> tutulup <code>+%5</code> üstündeyse (veya herhangi bir gün <code>+%15</code> / <code>EMA10 +%25</code> görürse) hissenin <strong>1/3&apos;ünü satar</strong> ve stopu giriş fiyatına (<strong>Breakeven</strong>) çeker.
                </li>
                <li className="p-2 rounded-lg bg-black/30 border border-white/5">
                  <strong className="text-sky-300">📉 EMA10 Gün Sonu Sörfü (21:50 CET):</strong> 2+ iş günü tutulan hissede kapanışa 10 dk kala fiyat <code>EMA10</code> altındaysa kalan tüm pozisyonu kapatır.
                </li>
                <li className="p-2 rounded-lg bg-black/30 border border-amber-500/30">
                  <strong className="text-amber-300">⏳ Zaman Stopu / Ölü Para (v2.0):</strong> Hisse <code>5 iş günü</code> geçmesine rağmen hâlâ kâr almadıysa ve getirisi <code>+%2.5</code> altındaysa gün sonunda otomatik kapatır; yürüyen hissede süre sınırı yoktur!
                </li>
                <li className="p-2 rounded-lg bg-black/30 border border-white/5">
                  <strong className="text-white/80">⚡ Günlük Kill-Switch:</strong> Günlük toplam kasa zararı <code>{state.config.dailyKillSwitchPct}%</code> sınırını aşarsa o gün yeni alımları kilitler.
                </li>
              </ul>
            </div>

            {/* 3. Regime & Risk Sizing */}
            <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/[0.04] p-4 space-y-2.5">
              <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-300">
                3. Piyasa Rejimi &amp; Maliyet Ayarları
              </div>
              <p className="text-[11px] text-white/55">
                Pozisyon sayısı ve işlem başı risk, <strong>Market Status</strong> trafik ışığına göre otomatik ayarlanır:
              </p>
              <table className="w-full text-[11px] font-mono">
                <thead>
                  <tr className="text-white/45 border-b border-white/10">
                    <th className="py-1.5 text-left">Rejim</th>
                    <th className="py-1.5 text-right">Max Poz</th>
                    <th className="py-1.5 text-right">Risk/İşlem</th>
                    <th className="py-1.5 text-right">Max Hisse%</th>
                  </tr>
                </thead>
                <tbody>
                  {(['green', 'yellow', 'red']).map((rk) => {
                    const rc = state.config.regimes[rk];
                    return (
                      <tr key={rk} className="border-b border-white/5">
                        <td className="py-2 font-bold uppercase">{rk}</td>
                        <td className="py-2 text-right">{rc.maxPositions}</td>
                        <td className="py-2 text-right">{rc.riskPct}%</td>
                        <td className="py-2 text-right">{rc.maxPosPct}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="p-2.5 rounded-lg bg-black/30 border border-white/5 text-[11px] text-white/70 space-y-1">
                <div>• <strong>Slippage (Kayma):</strong> %{state.config.slippagePct} (alışta yukarı, satışta aşağı)</div>
                <div>• <strong>Komisyon:</strong> %{state.config.commissionPct} (alış &amp; satışta)</div>
                <div>• <strong>Küsuratlı Hisse (Fractional):</strong> Aktif ($1,000 kasa = $50,000 oranıyla aynı)</div>
                <div>• <strong>Aynı Gün Tekrar Giriş:</strong> Kapalı (whipsaw önleme)</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
