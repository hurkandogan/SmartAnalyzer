import fs from 'fs';
import path from 'path';
import { fetchLiveQuotes } from '../services/liveQuotes.js';
import { sendOwnerPrivateTelegram } from '../services/telegram.js';
import { getNyTimeInfo } from './intradayGuardian.js';
import { getDb, initFirebase } from '../services/firebase.js';
import {
  ensurePaperBotTables,
  getPaperBotAnalytics,
  insertPaperEvent,
  upsertDailyEquity,
  upsertPaperTrade,
} from '../services/paperBotDb.js';
import { logger } from '../utils/logger.js';

const skipEventDedup = new Map(); // key: `${date}:${hour}:${symbol}` -> reason
const pendingBreakoutConfirm = new Map(); // symbol -> { firstSeenAt, dateStr, price }

// Paper Bot v1.1 Entry Window: 10:30 - 15:45 NY (16:30 - 21:45 CET) — skips opening 1h squat trap
export function isPaperBotEntryWindow(ny = getNyTimeInfo()) {
  return ny.isWeekday && ny.totalMinutes >= 630 && ny.totalMinutes <= 945;
}

function buildDbTradePayload(pos, extra = {}) {
  return {
    trade_id: pos.id,
    symbol: pos.symbol,
    tier: pos.tier,
    score: pos.score,
    sector: pos.sector,
    regime_at_entry: pos.regimeAtEntry,
    top_risk_at_entry: pos.topRiskAtEntry ?? null,
    entry_ts: pos.entryTime,
    entry_date: pos.entryDate,
    entry_hour_ny: pos.entryHourNy ?? null,
    entry_price: pos.entryPrice,
    raw_price: pos.rawPrice ?? pos.entryPrice,
    initial_shares: pos.initialShares,
    remaining_shares: pos.shares,
    cost_basis: pos.costBasis,
    initial_stop: pos.initialStopPrice,
    current_stop: pos.stopPrice,
    stop_dist_pct: pos.stopDistPct ?? null,
    ema10_at_entry: pos.ema10 ?? null,
    ema20_at_entry: pos.ema20 ?? null,
    sma50_at_entry: pos.sma50 ?? null,
    dist_ema10_pct: pos.distEma10Pct ?? null,
    rvol_at_entry: pos.rvolAtEntry ?? null,
    day_change_at_entry: pos.dayChangeAtEntry ?? null,
    range_pos_at_entry: pos.rangePosAtEntry ?? null,
    partial_taken: Boolean(pos.partialTaken),
    breakeven_armed: Boolean(pos.breakevenArmed),
    status: pos.shares <= 0.0001 ? 'CLOSED' : 'OPEN',
    realized_pnl_usd: pos.realizedPnl ?? 0,
    pnl_pct: pos.livePnlPct ?? 0,
    mfe_pct: pos.mfePct ?? 0,
    mae_pct: pos.maePct ?? 0,
    days_to_mfe: pos.daysToMfe ?? 0,
    ...extra,
  };
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_PATH = path.join(DATA_DIR, 'paper_bot_state.json');
const LOCAL_ANALYSES_PATH = path.join(DATA_DIR, 'latest_active_analyses.json');
const MARKET_STATUS_PATH = path.resolve(process.cwd(), 'python/logs/latest_market_status.json');

const DEFAULT_CONFIG = {
  enabled: true,
  initialCapital: 1000,
  slippagePct: 0.15,
  commissionPct: 0.05,
  maxPerSector: 3,
  dailyKillSwitchPct: -3.0,
  allowedTiers: ['A+', 'A'],
  regimes: {
    green: { maxPositions: 10, riskPct: 1.0, maxPosPct: 12 },
    yellow: { maxPositions: 5, riskPct: 0.75, maxPosPct: 18 },
    red: { maxPositions: 3, riskPct: 0.5, maxPosPct: 15 },
  },
};

function createFreshState(initialCapital = 1000) {
  const cap = Math.max(100, Number(initialCapital) || 1000);
  const nowIso = new Date().toISOString();
  return {
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
    config: {
      ...DEFAULT_CONFIG,
      initialCapital: cap,
      regimes: {
        green: { ...DEFAULT_CONFIG.regimes.green },
        yellow: { ...DEFAULT_CONFIG.regimes.yellow },
        red: { ...DEFAULT_CONFIG.regimes.red },
      },
    },
    cash: cap,
    peakEquity: cap,
    maxDrawdownPct: 0,
    positions: [],
    closedTrades: [],
    equityHistory: [
      {
        date: getNyTimeInfo().dateStr,
        equity: cap,
        cash: cap,
        invested: 0,
        openCount: 0,
        regime: 'unknown',
        totalReturnPct: 0,
      },
    ],
    decisionLog: [],
    tradedToday: {}, // { 'YYYY-MM-DD': ['SYM1', ...] }
    lastScanAt: null,
    lastMonitorAt: null,
    lastEodReportDate: null,
    dailyLossLockedDate: null,
  };
}

function loadState() {
  try {
    if (fs.existsSync(STATE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        parsed.config = {
          ...DEFAULT_CONFIG,
          ...(parsed.config || {}),
          regimes: {
            green: { ...DEFAULT_CONFIG.regimes.green, ...(parsed.config?.regimes?.green || {}) },
            yellow: { ...DEFAULT_CONFIG.regimes.yellow, ...(parsed.config?.regimes?.yellow || {}) },
            red: { ...DEFAULT_CONFIG.regimes.red, ...(parsed.config?.regimes?.red || {}) },
          },
        };
        if (!Array.isArray(parsed.positions)) parsed.positions = [];
        if (!Array.isArray(parsed.closedTrades)) parsed.closedTrades = [];
        if (!Array.isArray(parsed.equityHistory)) parsed.equityHistory = [];
        if (!Array.isArray(parsed.decisionLog)) parsed.decisionLog = [];
        if (!parsed.tradedToday) parsed.tradedToday = {};
        return parsed;
      }
    }
  } catch (err) {
    logger.warn(`[PaperBot] Failed to read state file, initializing fresh: ${err.message}`);
  }
  const fresh = createFreshState(1000);
  saveState(fresh);
  return fresh;
}

function saveState(state) {
  state.updatedAt = new Date().toISOString();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${STATE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, STATE_PATH);
}

function pushDecision(state, entry) {
  state.decisionLog.unshift({
    ts: new Date().toISOString(),
    ...entry,
  });
  if (state.decisionLog.length > 200) {
    state.decisionLog = state.decisionLog.slice(0, 200);
  }
}

function businessDaysBetween(startDateStr, endDateStr) {
  if (!startDateStr || !endDateStr || endDateStr <= startDateStr) return 0;
  const start = new Date(`${startDateStr}T12:00:00Z`);
  const end = new Date(`${endDateStr}T12:00:00Z`);
  let days = 0;
  const cur = new Date(start);
  while (cur < end) {
    cur.setUTCDate(cur.getUTCDate() + 1);
    const dow = cur.getUTCDay();
    if (dow !== 0 && dow !== 6) days++;
  }
  return days;
}

const SECTOR_ETF_RULES = [
  { etf: 'XBI', match: ['biotech'] },
  { etf: 'SMH', match: ['semiconductor'] },
  { etf: 'XLK', match: ['software', 'computer', 'electronic', 'electrical compo', 'technology', 'office/business'] },
  { etf: 'XLC', match: ['internet', 'media', 'telecom', 'advertis', 'entertainment', 'comm. serv', 'communication'] },
  { etf: 'XLV', match: ['pharma', 'healthcare', 'medical'] },
  { etf: 'XLE', match: ['oil&gas', 'oil & gas', 'energy', 'pipeline', 'coal'] },
  { etf: 'XLRE', match: ['reit', 'real estate'] },
  { etf: 'XLU', match: ['electric', 'utilities', 'water', 'gas'] },
  { etf: 'XLF', match: ['bank', 'finan', 'insurance', 'investment comp', 'private equity', 'savings'] },
  { etf: 'XLB', match: ['chemical', 'mining', 'iron/steel', 'steel', 'forest product', 'packaging', 'material'] },
  { etf: 'XLI', match: ['aerospace', 'defense', 'engineering', 'machinery', 'building', 'commercial serv', 'environmental', 'metal fabric', 'manufactur', 'transport', 'airline', 'trucking', 'industrial', 'distribution/wholesale'] },
  { etf: 'XLP', match: ['food', 'beverage', 'household', 'cosmetic', 'agricult', 'staple', 'defensive'] },
  { etf: 'XLY', match: ['retail', 'auto ', 'home furnish', 'home build', 'leisure', 'lodging', 'apparel', 'textile', 'discret', 'cyclical'] },
];

export function resolveSectorEtf(sectorName) {
  if (!sectorName) return null;
  const s = String(sectorName).toLowerCase().trim();
  if (!s || s === 'unknown') return null;
  for (const rule of SECTOR_ETF_RULES) {
    if (rule.match.some((kw) => s.includes(kw))) return rule.etf;
  }
  return null;
}

export function getLocalMarketRegime() {
  try {
    if (fs.existsSync(MARKET_STATUS_PATH)) {
      const ms = JSON.parse(fs.readFileSync(MARKET_STATUS_PATH, 'utf8'));
      const light = String(ms?.regime?.overall_light || 'yellow').toLowerCase();
      const sectorEtfs = {};
      if (Array.isArray(ms?.sector_etfs)) {
        for (const etf of ms.sector_etfs) {
          if (etf?.symbol) {
            sectorEtfs[String(etf.symbol).toUpperCase()] = {
              symbol: String(etf.symbol).toUpperCase(),
              name: etf.name || etf.symbol,
              light: String(etf.light || 'yellow').toLowerCase(),
              trend_state: String(etf.trend_state || '').toUpperCase(),
              change_1d_pct: Number(etf.change_1d_pct ?? 0),
              change_5d_pct: Number(etf.change_5d_pct ?? 0),
            };
          }
        }
      }
      return {
        light: ['green', 'yellow', 'red'].includes(light) ? light : 'yellow',
        score: ms?.regime?.composite_score ?? null,
        topRisk: ms?.top_detector?.score ?? null,
        updatedAt: ms?.generated_at || null,
        sectorEtfs,
      };
    }
  } catch (err) {
    logger.warn(`[PaperBot] Could not read local market status: ${err.message}`);
  }
  return { light: 'yellow', score: null, topRisk: null, updatedAt: null, sectorEtfs: {} };
}

async function loadActiveCandidatesPool() {
  // 1. Prefer 100% local cache written by analysisBot.js
  try {
    if (fs.existsSync(LOCAL_ANALYSES_PATH)) {
      const raw = JSON.parse(fs.readFileSync(LOCAL_ANALYSES_PATH, 'utf8'));
      if (Array.isArray(raw?.items) && raw.items.length > 0) {
        return raw.items;
      }
    }
  } catch (err) {
    logger.warn(`[PaperBot] Local analyses cache read failed: ${err.message}`);
  }

  // 2. One-time read-only fallback from Firestore active_analyses cache (0 writes!)
  try {
    let db = getDb();
    if (!db) {
      initFirebase();
      db = getDb();
    }
    if (db) {
      const metaSnap = await db.collection('screener').doc('active_analyses_meta').get();
      if (metaSnap.exists) {
        const chunkCount = Number(metaSnap.data()?.chunk_count) || 0;
        const chunks = await Promise.all(
          Array.from({ length: chunkCount }, (_, i) =>
            db.collection('screener').doc(`active_analyses_chunk_${i}`).get()
          )
        );
        const items = [];
        for (const s of chunks) {
          if (s.exists && Array.isArray(s.data()?.items)) {
            items.push(...s.data().items);
          }
        }
        if (items.length > 0) {
          fs.mkdirSync(DATA_DIR, { recursive: true });
          fs.writeFileSync(
            LOCAL_ANALYSES_PATH,
            JSON.stringify({ items, updatedAt: new Date().toISOString() }, null, 2),
            'utf8'
          );
          return items;
        }
      }
    }
  } catch (err) {
    logger.warn(`[PaperBot] Fallback candidate load failed: ${err.message}`);
  }

  return [];
}

function extractQualifyingQullamaggieCandidates(allItems, allowedTiers = ['A+', 'A']) {
  const tierSet = new Set(allowedTiers);
  const out = [];

  for (const item of allItems || []) {
    const sym = String(item.symbol || '').toUpperCase();
    const q = item.analysis?.qullamaggie;
    if (!sym || !q) continue;
    if (q.status !== 'candidate') continue;
    if (q.lifecycle_status === 'paused') continue;
    if (!tierSet.has(q.conviction_tier)) continue;

    let reasonObj = {};
    try {
      reasonObj = typeof q.reason === 'string' ? JSON.parse(q.reason || '{}') : q.reason || {};
    } catch {}

    const tech = item.technicals || {};
    const fund = item.fundamentals || {};
    const ema10 = Number(tech.ema_10 || reasonObj.ema_10 || 0);
    const ema20 = Number(tech.ema_20 || reasonObj.ema_20 || 0);
    const sma50 = Number(tech.sma_50 || reasonObj.sma_50 || 0);
    const avgVolume = Number(tech.avg_volume || reasonObj.avg_volume || 0);
    const pivotHigh = Number(reasonObj.pivot_high || 0);
    const suggestedStop = Number(q.suggested_stop || 0);
    const sector = q.sector || fund.sector || item.analysis?.sector || 'Unknown';
    const daysToEarnings =
      q.days_to_earnings != null
        ? Number(q.days_to_earnings)
        : reasonObj.days_to_earnings != null
          ? Number(reasonObj.days_to_earnings)
          : 999;

    out.push({
      symbol: sym,
      tier: q.conviction_tier,
      score: Number(q.conviction_score || q.score || 0),
      sector,
      ema10,
      ema20,
      sma50,
      avgVolume,
      pivotHigh,
      suggestedStop,
      daysToEarnings,
      waveStart: q.wave_start_date || null,
    });
  }

  // Sort: A+ first, then highest score
  out.sort((a, b) => {
    const tA = a.tier === 'A+' ? 2 : 1;
    const tB = b.tier === 'A+' ? 2 : 1;
    if (tB !== tA) return tB - tA;
    return b.score - a.score;
  });

  return out;
}

export function computeStats(state) {
  const invested = state.positions.reduce(
    (sum, p) => sum + Number(p.shares || 0) * Number(p.livePrice || p.entryPrice || 0),
    0
  );
  const cash = Number(state.cash || 0);
  const equity = cash + invested;
  const initial = Number(state.config?.initialCapital || 1000);
  const totalPnl = equity - initial;
  const totalReturnPct = initial > 0 ? (totalPnl / initial) * 100 : 0;

  if (equity > (state.peakEquity || initial)) {
    state.peakEquity = equity;
  }
  const ddPct = state.peakEquity > 0 ? ((equity - state.peakEquity) / state.peakEquity) * 100 : 0;
  if (ddPct < (state.maxDrawdownPct || 0)) {
    state.maxDrawdownPct = Number(ddPct.toFixed(2));
  }

  const closed = state.closedTrades || [];
  const wins = closed.filter((t) => Number(t.pnlUsd) > 0);
  const losses = closed.filter((t) => Number(t.pnlUsd) <= 0);
  const grossWin = wins.reduce((s, t) => s + Number(t.pnlUsd), 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + Number(t.pnlUsd), 0));
  const winRate = closed.length > 0 ? (wins.length / closed.length) * 100 : 0;
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 99 : 0;
  const avgWinPct =
    wins.length > 0 ? wins.reduce((s, t) => s + Number(t.pnlPct || 0), 0) / wins.length : 0;
  const avgLossPct =
    losses.length > 0 ? losses.reduce((s, t) => s + Number(t.pnlPct || 0), 0) / losses.length : 0;

  return {
    equity: Number(equity.toFixed(2)),
    cash: Number(cash.toFixed(2)),
    invested: Number(invested.toFixed(2)),
    initialCapital: Number(initial.toFixed(2)),
    totalPnl: Number(totalPnl.toFixed(2)),
    totalReturnPct: Number(totalReturnPct.toFixed(2)),
    currentDrawdownPct: Number(ddPct.toFixed(2)),
    maxDrawdownPct: Number((state.maxDrawdownPct || 0).toFixed(2)),
    openCount: state.positions.length,
    totalTrades: closed.length,
    wins: wins.length,
    losses: losses.length,
    winRate: Number(winRate.toFixed(1)),
    profitFactor: Number(profitFactor.toFixed(2)),
    avgWinPct: Number(avgWinPct.toFixed(2)),
    avgLossPct: Number(avgLossPct.toFixed(2)),
  };
}

function executeSimulatedSell(state, pos, sharesToSell, rawPrice, reason, nyDateStr) {
  const slip = Number(state.config.slippagePct || 0.15) / 100;
  const comm = Number(state.config.commissionPct || 0.05) / 100;
  const fillPrice = Number((rawPrice * (1 - slip)).toFixed(4));
  const grossProceeds = sharesToSell * fillPrice;
  const fee = grossProceeds * comm;
  const netProceeds = grossProceeds - fee;

  const costFraction = pos.shares > 0 ? (sharesToSell / pos.shares) * pos.costBasis : 0;
  const tradePnlUsd = netProceeds - costFraction;
  const tradePnlPct = costFraction > 0 ? (tradePnlUsd / costFraction) * 100 : 0;

  state.cash = Number((state.cash + netProceeds).toFixed(4));
  pos.shares = Number((pos.shares - sharesToSell).toFixed(6));
  pos.costBasis = Number(Math.max(0, pos.costBasis - costFraction).toFixed(4));
  pos.realizedPnl = Number(((pos.realizedPnl || 0) + tradePnlUsd).toFixed(2));

  const isFullClose = pos.shares <= 0.0001;
  const holdDays = businessDaysBetween(pos.entryDate, nyDateStr);
  const initialRiskPerShare = Math.max(0.01, pos.entryPrice - pos.initialStopPrice);
  const rMultiple = (fillPrice - pos.entryPrice) / initialRiskPerShare;

  if (isFullClose) {
    const totalTradePnl = Number(pos.realizedPnl.toFixed(2));
    const totalInitialCost = pos.initialShares * pos.entryPrice;
    const totalPnlPct = totalInitialCost > 0 ? (totalTradePnl / totalInitialCost) * 100 : tradePnlPct;

    state.closedTrades.unshift({
      id: pos.id,
      symbol: pos.symbol,
      tier: pos.tier,
      sector: pos.sector,
      entryDate: pos.entryDate,
      exitDate: nyDateStr,
      entryPrice: pos.entryPrice,
      exitPrice: fillPrice,
      shares: pos.initialShares,
      pnlUsd: totalTradePnl,
      pnlPct: Number(totalPnlPct.toFixed(2)),
      rMultiple: Number(rMultiple.toFixed(2)),
      holdDays,
      exitReason: reason,
    });
    state.positions = state.positions.filter((p) => p.id !== pos.id);
  }

  return {
    fillPrice,
    netProceeds: Number(netProceeds.toFixed(2)),
    tradePnlUsd: Number(tradePnlUsd.toFixed(2)),
    tradePnlPct: Number(tradePnlPct.toFixed(2)),
    isFullClose,
    holdDays,
    rMultiple: Number(rMultiple.toFixed(2)),
  };
}

/**
 * Layer 1: Position Monitor (runs every 60s during US market hours 09:30-16:00 NY).
 * Checks intraday stop-loss, 1/3 profit-take + breakeven, parabolic trim, and 15:50 NY EMA10 EOD stop.
 */
export async function runPaperBotMonitor({ force = false, isEod = false } = {}) {
  const state = loadState();
  if (!state.config.enabled && !force) {
    return { skipped: true, reason: 'disabled' };
  }

  const ny = getNyTimeInfo();
  if (!force && !ny.isMarketOpen) {
    return { skipped: true, reason: 'outside_us_market_hours' };
  }

  const isEodWindow = isEod || (ny.totalMinutes >= 950 && ny.totalMinutes <= 960); // 15:50 - 16:00 NY
  const isScorecardWindow = ny.totalMinutes >= 954 && ny.totalMinutes <= 962; // 15:54 - 16:02 NY

  // Refresh latest EMA10/20/50 for open positions from local analyses cache
  const allCandidates = await loadActiveCandidatesPool();
  const techBySym = new Map();
  for (const item of allCandidates) {
    if (item?.symbol && item?.technicals) {
      techBySym.set(String(item.symbol).toUpperCase(), item.technicals);
    }
  }

  const openSymbols = state.positions.map((p) => p.symbol);
  const quotes = openSymbols.length > 0 ? await fetchLiveQuotes(openSymbols, 8) : new Map();

  let actionsTaken = 0;

  for (const pos of [...state.positions]) {
    const q = quotes.get(pos.symbol);
    if (!q || !q.price) continue;

    const livePrice = q.price;
    pos.livePrice = livePrice;
    pos.lastUpdatedAt = new Date().toISOString();

    const freshTech = techBySym.get(pos.symbol);
    if (freshTech?.ema_10) pos.ema10 = Number(freshTech.ema_10);
    if (freshTech?.ema_20) pos.ema20 = Number(freshTech.ema_20);
    if (freshTech?.sma_50) pos.sma50 = Number(freshTech.sma_50);

    const holdDays = businessDaysBetween(pos.entryDate, ny.dateStr);
    const unrealizedUsd = pos.shares * livePrice - pos.costBasis;
    const gainPct = pos.entryPrice > 0 ? ((livePrice - pos.entryPrice) / pos.entryPrice) * 100 : 0;
    pos.livePnl = Number(unrealizedUsd.toFixed(2));
    pos.livePnlPct = Number(gainPct.toFixed(2));
    if (gainPct > (pos.mfePct ?? 0)) {
      pos.mfePct = Number(gainPct.toFixed(2));
      pos.daysToMfe = holdDays;
    }
    pos.maePct = Number(Math.min(pos.maePct ?? 0, gainPct).toFixed(2));

    // 1. Hard Intraday Stop-Loss Check (check dayLow or current livePrice)
    if (livePrice <= pos.stopPrice) {
      const reason = pos.breakevenArmed ? 'BREAKEVEN_STOP' : 'STOP_LOSS';
      const exec = executeSimulatedSell(state, pos, pos.shares, livePrice, reason, ny.dateStr);
      actionsTaken++;
      const totalTradePnl = Number((pos.realizedPnl || 0).toFixed(2));
      const totalInitCost = pos.initialShares * pos.entryPrice;
      const totalPnlPct = totalInitCost > 0 ? Number(((totalTradePnl / totalInitCost) * 100).toFixed(2)) : exec.tradePnlPct;
      await Promise.all([
        upsertPaperTrade(
          buildDbTradePayload(pos, {
            status: 'CLOSED',
            exit_ts: new Date().toISOString(),
            exit_date: ny.dateStr,
            exit_price: exec.fillPrice,
            exit_reason: reason,
            realized_pnl_usd: totalTradePnl,
            pnl_pct: totalPnlPct,
            r_multiple: exec.rMultiple,
            hold_days: exec.holdDays,
          })
        ),
        insertPaperEvent({
          ny_date: ny.dateStr,
          action: reason,
          symbol: pos.symbol,
          tier: pos.tier,
          sector: pos.sector,
          price: exec.fillPrice,
          regime: pos.regimeAtEntry,
          reason: `${reason} @ $${exec.fillPrice.toFixed(2)} | P/L: ${totalTradePnl >= 0 ? '+' : ''}$${totalTradePnl.toFixed(2)} (${totalPnlPct}%) | MFE ${pos.mfePct}% / MAE ${pos.maePct}%`,
        }),
      ]);
      pushDecision(state, {
        action: reason,
        symbol: pos.symbol,
        price: exec.fillPrice,
        detail: `${reason === 'BREAKEVEN_STOP' ? 'Breakeven stop' : 'Stop-loss'} tetiklendi ($${exec.fillPrice.toFixed(2)}) | P/L: ${exec.tradePnlUsd >= 0 ? '+' : ''}$${exec.tradePnlUsd.toFixed(2)} (${exec.tradePnlPct >= 0 ? '+' : ''}${exec.tradePnlPct.toFixed(1)}%)`,
      });
      const stats = computeStats(state);
      const emoji = exec.tradePnlUsd >= 0 ? '🛡️' : '🛑';
      await sendOwnerPrivateTelegram(
        `${emoji} <b>[🤖 PAPER BOT — ${reason === 'BREAKEVEN_STOP' ? 'BREAKEVEN ÇIKIŞ' : 'STOP-LOSS'}]</b>\n` +
          `Hisse: <b>${pos.symbol}</b> [${pos.tier}]\n` +
          `Giriş: $${pos.entryPrice.toFixed(2)} → Çıkış: <b>$${exec.fillPrice.toFixed(2)}</b>\n` +
          `İşlem P/L: <b>${exec.tradePnlUsd >= 0 ? '+' : ''}$${exec.tradePnlUsd.toFixed(2)} (${exec.tradePnlPct >= 0 ? '+' : ''}${exec.tradePnlPct.toFixed(1)}%)</b>\n` +
          `Kasa: <b>$${stats.equity.toFixed(2)}</b> (${stats.totalReturnPct >= 0 ? '+' : ''}${stats.totalReturnPct.toFixed(2)}%)`
      );
      continue;
    }

    // 2. Partial Profit Take (1/3) + Arm Breakeven:
    //    (a) 3+ business days held AND >= +5% gain, OR
    //    (b) >= +15% gain on any day, OR
    //    (c) Parabolic >= +25% above EMA10
    const extEma10Pct = pos.ema10 > 0 ? ((livePrice - pos.ema10) / pos.ema10) * 100 : 0;
    const triggerPartial =
      !pos.partialTaken &&
      ((holdDays >= 3 && gainPct >= 5.0) || gainPct >= 15.0 || extEma10Pct >= 25.0);

    if (triggerPartial) {
      const trimShares = Number((pos.shares / 3).toFixed(6));
      const trimReason = extEma10Pct >= 25.0 ? 'PARABOLIC_TRIM' : 'PARTIAL_1_3_PROFIT';
      const exec = executeSimulatedSell(state, pos, trimShares, livePrice, trimReason, ny.dateStr);
      pos.partialTaken = true;
      pos.breakevenArmed = true;
      pos.stopPrice = Number(Math.max(pos.stopPrice, pos.entryPrice).toFixed(2));
      actionsTaken++;

      await Promise.all([
        upsertPaperTrade(buildDbTradePayload(pos, { hold_days: holdDays })),
        insertPaperEvent({
          ny_date: ny.dateStr,
          action: 'PARTIAL_TRIM',
          symbol: pos.symbol,
          tier: pos.tier,
          sector: pos.sector,
          price: exec.fillPrice,
          regime: pos.regimeAtEntry,
          reason: `1/3 trim (+${gainPct.toFixed(1)}%, +$${exec.tradePnlUsd.toFixed(2)}) & BE stop $${pos.stopPrice.toFixed(2)}`,
        }),
      ]);

      pushDecision(state, {
        action: 'PARTIAL_TRIM',
        symbol: pos.symbol,
        price: exec.fillPrice,
        detail: `1/3 kâr alındı (+${gainPct.toFixed(1)}%, +$${exec.tradePnlUsd.toFixed(2)}) & Stop → Breakeven ($${pos.stopPrice.toFixed(2)})`,
      });

      const stats = computeStats(state);
      await sendOwnerPrivateTelegram(
        `💰 <b>[🤖 PAPER BOT — 1/3 KÂR AL + FREE ROLL]</b>\n` +
          `Hisse: <b>${pos.symbol}</b> [${pos.tier}] (${holdDays}g)\n` +
          `Satış: $${exec.fillPrice.toFixed(2)} (<b>+${gainPct.toFixed(1)}%</b>) → Cebe: <b>+$${exec.tradePnlUsd.toFixed(2)}</b>\n` +
          `Yeni Stop: <b>$${pos.stopPrice.toFixed(2)} (Breakeven — Sıfır Risk!)</b>\n` +
          `Kasa: <b>$${stats.equity.toFixed(2)}</b> (${stats.totalReturnPct >= 0 ? '+' : ''}${stats.totalReturnPct.toFixed(2)}%)`
      );
      continue;
    }

    // 3. EOD EMA10 Trailing Stop (15:50 NY, only for positions held >= 2 business days)
    if (isEodWindow && holdDays >= 2 && pos.ema10 > 0 && livePrice < pos.ema10) {
      const exec = executeSimulatedSell(state, pos, pos.shares, livePrice, 'EMA10_EOD_TRAIL', ny.dateStr);
      actionsTaken++;
      const totalTradePnl = Number((pos.realizedPnl || 0).toFixed(2));
      const totalInitCost = pos.initialShares * pos.entryPrice;
      const totalPnlPct = totalInitCost > 0 ? Number(((totalTradePnl / totalInitCost) * 100).toFixed(2)) : exec.tradePnlPct;
      await Promise.all([
        upsertPaperTrade(
          buildDbTradePayload(pos, {
            status: 'CLOSED',
            exit_ts: new Date().toISOString(),
            exit_date: ny.dateStr,
            exit_price: exec.fillPrice,
            exit_reason: 'EMA10_EOD_TRAIL',
            realized_pnl_usd: totalTradePnl,
            pnl_pct: totalPnlPct,
            r_multiple: exec.rMultiple,
            hold_days: exec.holdDays,
          })
        ),
        insertPaperEvent({
          ny_date: ny.dateStr,
          action: 'EMA10_EXIT',
          symbol: pos.symbol,
          tier: pos.tier,
          sector: pos.sector,
          price: exec.fillPrice,
          regime: pos.regimeAtEntry,
          reason: `EOD close $${exec.fillPrice.toFixed(2)} < EMA10 $${pos.ema10.toFixed(2)} | MFE ${pos.mfePct}% / MAE ${pos.maePct}%`,
        }),
      ]);
      pushDecision(state, {
        action: 'EMA10_EXIT',
        symbol: pos.symbol,
        price: exec.fillPrice,
        detail: `Gün sonu EMA10 ($${pos.ema10.toFixed(2)}) altı kapanış → Çıkış $${exec.fillPrice.toFixed(2)} | P/L: ${exec.tradePnlUsd >= 0 ? '+' : ''}$${exec.tradePnlUsd.toFixed(2)}`,
      });
      const stats = computeStats(state);
      await sendOwnerPrivateTelegram(
        `📉 <b>[🤖 PAPER BOT — EMA10 GÜN SONU ÇIKIŞ]</b>\n` +
          `Hisse: <b>${pos.symbol}</b> (${holdDays}g tutuldu)\n` +
          `Kapanış: $${exec.fillPrice.toFixed(2)} &lt; EMA10 ($${pos.ema10.toFixed(2)})\n` +
          `Toplam P/L: <b>${exec.tradePnlUsd >= 0 ? '+' : ''}$${exec.tradePnlUsd.toFixed(2)} (${exec.tradePnlPct >= 0 ? '+' : ''}${exec.tradePnlPct.toFixed(1)}%)</b>\n` +
          `Kasa: <b>$${stats.equity.toFixed(2)}</b> (${stats.totalReturnPct >= 0 ? '+' : ''}${stats.totalReturnPct.toFixed(2)}%)`
      );
      continue;
    }

    // 4. EOD Time Stop — Dead Money Guard (v2.0: held >= 5 business days, no partial yet, gain < +2.5%)
    if (isEodWindow && holdDays >= 5 && !pos.partialTaken && gainPct < 2.5) {
      const exec = executeSimulatedSell(state, pos, pos.shares, livePrice, 'TIME_STOP_STAGNANT', ny.dateStr);
      actionsTaken++;
      const totalTradePnl = Number((pos.realizedPnl || 0).toFixed(2));
      const totalInitCost = pos.initialShares * pos.entryPrice;
      const totalPnlPct = totalInitCost > 0 ? Number(((totalTradePnl / totalInitCost) * 100).toFixed(2)) : exec.tradePnlPct;
      await Promise.all([
        upsertPaperTrade(
          buildDbTradePayload(pos, {
            status: 'CLOSED',
            exit_ts: new Date().toISOString(),
            exit_date: ny.dateStr,
            exit_price: exec.fillPrice,
            exit_reason: 'TIME_STOP_STAGNANT',
            realized_pnl_usd: totalTradePnl,
            pnl_pct: totalPnlPct,
            r_multiple: exec.rMultiple,
            hold_days: exec.holdDays,
          })
        ),
        insertPaperEvent({
          ny_date: ny.dateStr,
          action: 'TIME_STOP',
          symbol: pos.symbol,
          tier: pos.tier,
          sector: pos.sector,
          price: exec.fillPrice,
          regime: pos.regimeAtEntry,
          reason: `5+ iş günü (${holdDays}g) yürümedi (${gainPct >= 0 ? '+' : ''}${gainPct.toFixed(1)}% < +2.5%) → Ölü para çıkışı`,
        }),
      ]);
      pushDecision(state, {
        action: 'TIME_STOP',
        symbol: pos.symbol,
        price: exec.fillPrice,
        detail: `⏳ Zaman Stopu (${holdDays}g, ${gainPct >= 0 ? '+' : ''}${gainPct.toFixed(1)}% < +2.5%) → Ölü para çıkışı $${exec.fillPrice.toFixed(2)} | P/L: ${exec.tradePnlUsd >= 0 ? '+' : ''}$${exec.tradePnlUsd.toFixed(2)}`,
      });
      const stats = computeStats(state);
      await sendOwnerPrivateTelegram(
        `⏳ <b>[🤖 PAPER BOT — ZAMAN STOPU (ÖLÜ PARA)]</b>\n` +
          `Hisse: <b>${pos.symbol}</b> (${holdDays} iş günü tutuldu, yürümedi)\n` +
          `Çıkış: $${exec.fillPrice.toFixed(2)} (Getiri: <b>${gainPct >= 0 ? '+' : ''}${gainPct.toFixed(1)}%</b> &lt; +%2.5)\n` +
          `Toplam P/L: <b>${exec.tradePnlUsd >= 0 ? '+' : ''}$${exec.tradePnlUsd.toFixed(2)}</b> | Nakit yeni lidere açıldı!\n` +
          `Kasa: <b>$${stats.equity.toFixed(2)}</b> (${stats.totalReturnPct >= 0 ? '+' : ''}${stats.totalReturnPct.toFixed(2)}%)`
      );
      continue;
    }

    // Periodically persist MFE/MAE updates for still-open trades
    await upsertPaperTrade(buildDbTradePayload(pos, { hold_days: holdDays }));
  }

  // Update daily equity snapshot & check Kill-Switch
  const stats = computeStats(state);
  const regime = getLocalMarketRegime();

  const existingDayIdx = state.equityHistory.findIndex((e) => e.date === ny.dateStr);
  const snapshot = {
    date: ny.dateStr,
    equity: stats.equity,
    cash: stats.cash,
    invested: stats.invested,
    openCount: stats.openCount,
    regime: regime.light,
    totalReturnPct: stats.totalReturnPct,
  };
  if (existingDayIdx >= 0) {
    state.equityHistory[existingDayIdx] = snapshot;
  } else {
    state.equityHistory.push(snapshot);
  }

  // Daily Kill-Switch check vs previous day's equity
  const prevSnapshot =
    state.equityHistory.length >= 2 ? state.equityHistory[state.equityHistory.length - 2] : null;
  const prevEq = prevSnapshot ? prevSnapshot.equity : state.config.initialCapital;
  const dailyPnlUsd = Number((stats.equity - prevEq).toFixed(2));
  const dailyChangePct = prevEq > 0 ? ((stats.equity - prevEq) / prevEq) * 100 : 0;

  await upsertDailyEquity({
    ny_date: ny.dateStr,
    equity: stats.equity,
    cash: stats.cash,
    invested: stats.invested,
    open_count: stats.openCount,
    regime: regime.light,
    top_risk: regime.topRisk,
    daily_pnl_usd: dailyPnlUsd,
    daily_return_pct: Number(dailyChangePct.toFixed(2)),
    total_return_pct: stats.totalReturnPct,
    drawdown_pct: stats.currentDrawdownPct,
  });
  if (dailyChangePct <= state.config.dailyKillSwitchPct && state.dailyLossLockedDate !== ny.dateStr) {
    state.dailyLossLockedDate = ny.dateStr;
    pushDecision(state, {
      action: 'KILL_SWITCH',
      symbol: 'PORTFOLIO',
      price: stats.equity,
      detail: `Günlük zarar ${dailyChangePct.toFixed(2)}% limitini aştı — bugün yeni alım kilitlendi.`,
    });
  }

  // Daily 15:55 NY Private Telegram Scorecard
  if (isScorecardWindow && state.lastEodReportDate !== ny.dateStr) {
    state.lastEodReportDate = ny.dateStr;
    const openLines =
      state.positions.length > 0
        ? state.positions
            .map(
              (p) =>
                `• <b>${p.symbol}</b> [${p.tier}]: $${(p.livePrice || p.entryPrice).toFixed(2)} (${p.livePnlPct >= 0 ? '+' : ''}${(p.livePnlPct || 0).toFixed(1)}%${p.breakevenArmed ? ' 🛡️BE' : ''})`
            )
            .join('\n')
        : '• Açık pozisyon yok (Nakitte)';

    const msg =
      `📊 <b>[🤖 PAPER BOT — GÜN SONU KARNESİ (${ny.dateStr})]</b>\n\n` +
      `💰 Kasa: <b>$${stats.equity.toFixed(2)}</b> (Başlangıç: $${stats.initialCapital.toFixed(0)})\n` +
      `📈 Toplam Getiri: <b>${stats.totalPnl >= 0 ? '+' : ''}$${stats.totalPnl.toFixed(2)} (${stats.totalReturnPct >= 0 ? '+' : ''}${stats.totalReturnPct.toFixed(2)}%)</b>\n` +
      `📅 Bugün: <b>${dailyChangePct >= 0 ? '+' : ''}${dailyChangePct.toFixed(2)}%</b> | Piyasa: <b>${regime.light.toUpperCase()}</b>\n` +
      `🎯 Win Rate: <b>${stats.winRate}%</b> (${stats.wins}W/${stats.losses}L) | PF: <b>${stats.profitFactor}</b> | Max DD: <b>${stats.maxDrawdownPct}%</b>\n\n` +
      `<b>Açık Pozisyonlar (${state.positions.length}):</b>\n${openLines}`;

    await sendOwnerPrivateTelegram(msg);
  }

  state.lastMonitorAt = new Date().toISOString();
  saveState(state);

  return { monitored: openSymbols.length, actionsTaken, equity: stats.equity };
}

/**
 * Layer 2: Autonomous Entry Scanner (runs every 5m during 09:45 - 15:45 NY).
 * Scans active A+ / A Qullamaggie candidates with LIVE intraday trend (SYRE guard),
 * breakout, projected RVOL, extension, and sector caps.
 */
export async function runPaperBotEntryScan({ force = false } = {}) {
  const state = loadState();
  if (!state.config.enabled && !force) {
    return { skipped: true, reason: 'disabled' };
  }

  const ny = getNyTimeInfo();
  if (!force && !isPaperBotEntryWindow(ny)) {
    return { skipped: true, reason: 'outside_entry_window_1030_1545_ny' };
  }

  if (state.dailyLossLockedDate === ny.dateStr) {
    return { skipped: true, reason: 'daily_kill_switch_active' };
  }

  const regime = getLocalMarketRegime();
  const regimeCfg = state.config.regimes[regime.light] || state.config.regimes.yellow;

  const allItems = await loadActiveCandidatesPool();
  const candidates = extractQualifyingQullamaggieCandidates(allItems, state.config.allowedTiers);

  if (candidates.length === 0) {
    state.lastScanAt = new Date().toISOString();
    saveState(state);
    return { scanned: 0, bought: 0, regime: regime.light };
  }

  const openSet = new Set(state.positions.map((p) => p.symbol));
  const todayTraded = new Set(state.tradedToday[ny.dateStr] || []);

  // Only quote symbols we don't already hold
  const toQuote = candidates.filter((c) => !openSet.has(c.symbol)).map((c) => c.symbol);
  const quotes = toQuote.length > 0 ? await fetchLiveQuotes(toQuote, 8) : new Map();

  let boughtCount = 0;
  const skippedSummary = [];

  for (const cand of candidates) {
    if (state.positions.length >= regimeCfg.maxPositions) break;
    if (openSet.has(cand.symbol) || todayTraded.has(cand.symbol)) continue;

    const q = quotes.get(cand.symbol);
    if (!q || !q.price || q.price <= 0) continue;

    const price = q.price;
    const distEma10Pct = cand.ema10 > 0 ? ((price - cand.ema10) / cand.ema10) * 100 : 0;
    const dayRange = Math.max(0.01, q.dayHigh - q.dayLow);
    const rangePos = (price - q.dayLow) / dayRange;
    const projectedVol = q.volume / Math.max(0.05, ny.elapsedFraction);
    const projRvol = cand.avgVolume > 0 ? projectedVol / cand.avgVolume : 1.0;

    const recordSkip = async (reasonText) => {
      skippedSummary.push({ symbol: cand.symbol, reason: reasonText });
      const gateKey = reasonText.split('(')[0].trim();
      const dedupKey = `${ny.dateStr}:${ny.hour}:${cand.symbol}`;
      if (skipEventDedup.get(dedupKey) !== gateKey) {
        skipEventDedup.set(dedupKey, gateKey);
        if (skipEventDedup.size > 500) skipEventDedup.clear();
        await insertPaperEvent({
          ny_date: ny.dateStr,
          action: 'SKIP',
          symbol: cand.symbol,
          tier: cand.tier,
          sector: cand.sector,
          price,
          regime: regime.light,
          rvol: Number(projRvol.toFixed(2)),
          dist_ema10_pct: Number(distEma10Pct.toFixed(2)),
          day_change_pct: q.changePct,
          range_pos: Number((rangePos * 100).toFixed(1)),
          reason: reasonText,
        });
      }
    };

    // Gate 0 (v2.0 Penny Guard): Minimum $15 stock price
    if (price < 15.0) {
      await recordSkip(`Fiyat < $15 ($${price.toFixed(2)})`);
      continue;
    }

    // Gate 1: SYRE Guard — LIVE intraday price must be above EMA10, EMA20, and SMA50!
    if (cand.ema10 > 0 && price < cand.ema10) {
      await recordSkip(`Canlı fiyat < EMA10 ($${price.toFixed(2)} < $${cand.ema10.toFixed(2)})`);
      continue;
    }
    if (cand.ema20 > 0 && price < cand.ema20) {
      await recordSkip(`Canlı fiyat < EMA20 ($${price.toFixed(2)} < $${cand.ema20.toFixed(2)})`);
      continue;
    }
    if (cand.sma50 > 0 && price < cand.sma50) {
      await recordSkip(`Canlı fiyat < SMA50 ($${price.toFixed(2)} < $${cand.sma50.toFixed(2)})`);
      continue;
    }

    // Gate 2 (v2.0 EMA10 Pullback Zone): Must be tight to EMA10 (<= +3.0% — no chasing extended tops!)
    if (distEma10Pct > 3.0) {
      await recordSkip(`EMA10'dan fazla uzamış (+${distEma10Pct.toFixed(1)}%, max +%3.0)`);
      continue;
    }

    // Gate 3 (v2.0 Intraday Support Bounce): Holding upper 50% of day's range (bounced off low, not a falling knife)
    if (rangePos < 0.5) {
      await recordSkip(
        `Gün içi zayıf / düşen bıçak (${q.changePct >= 0 ? '+' : ''}${q.changePct.toFixed(1)}%, range %${Math.round(rangePos * 100)})`
      );
      continue;
    }

    // Gate 4 (v2.0 Pullback Volume Floor): Projected Intraday Volume >= 0.70x (calm pullback OK, dead tape blocked)
    if (cand.avgVolume > 0 && projRvol < 0.7) {
      await recordSkip(`Hacim ölü (Proj. RVOL ${projRvol.toFixed(2)}x)`);
      continue;
    }

    // Gate 5: Earnings & Sector Cap
    if (cand.daysToEarnings >= 0 && cand.daysToEarnings < 5) {
      await recordSkip(`Earnings çok yakın (${cand.daysToEarnings}g)`);
      continue;
    }
    const sameSectorCount = state.positions.filter(
      (p) => p.sector && cand.sector && p.sector.toLowerCase() === cand.sector.toLowerCase()
    ).length;
    if (sameSectorCount >= state.config.maxPerSector) {
      await recordSkip(`Sektör limiti dolu (${cand.sector})`);
      continue;
    }

    // Gate 5b (v1.2 Sector Health Guard): Block WEAK / LAGGING / RED sectors (allow LEADING / IMPROVING / NEUTRAL)
    const sectorEtfSym = resolveSectorEtf(cand.sector);
    const sectorEtfInfo = sectorEtfSym ? regime.sectorEtfs?.[sectorEtfSym] : null;
    if (
      sectorEtfInfo &&
      (sectorEtfInfo.light === 'red' || ['WEAK', 'LAGGING'].includes(sectorEtfInfo.trend_state))
    ) {
      await recordSkip(
        `Zayıf sektör bloklandı (${sectorEtfSym}: ${sectorEtfInfo.trend_state || 'RED'}, ${sectorEtfInfo.change_1d_pct >= 0 ? '+' : ''}${sectorEtfInfo.change_1d_pct.toFixed(2)}%)`
      );
      continue;
    }

    // Gate 6 (v1.1 Anti-Squat): Require 2 consecutive 5-min scans passing all gates (skip if manual force)
    if (!force) {
      const prevConfirm = pendingBreakoutConfirm.get(cand.symbol);
      const nowMs = Date.now();
      const isValidFollowThrough =
        prevConfirm &&
        prevConfirm.dateStr === ny.dateStr &&
        nowMs - prevConfirm.firstSeenAt >= 4 * 60 * 1000 &&
        nowMs - prevConfirm.firstSeenAt <= 20 * 60 * 1000;

      if (!isValidFollowThrough) {
        pendingBreakoutConfirm.set(cand.symbol, {
          firstSeenAt: nowMs,
          dateStr: ny.dateStr,
          price,
        });
        await recordSkip(`Teyit bekleniyor (1/2 tarama geçti @ $${price.toFixed(2)}, 5 dk sonra teyit edilecek)`);
        continue;
      }
      // Confirmed on 2nd scan! Clear pending flag and proceed to buy
      pendingBreakoutConfirm.delete(cand.symbol);
    }

    // Compute realistic fill price & stop-loss (v2.0: tighter clamp between 3% and 7%)
    const slip = Number(state.config.slippagePct || 0.15) / 100;
    const comm = Number(state.config.commissionPct || 0.05) / 100;
    const fillPrice = Number((price * (1 + slip)).toFixed(4));

    const rawStop =
      cand.suggestedStop > 0 && cand.suggestedStop < fillPrice
        ? Math.min(q.dayLow * 0.997, cand.suggestedStop)
        : q.dayLow * 0.997;
    const minStop = fillPrice * 0.93; // max 7% stop
    const maxStop = fillPrice * 0.97; // min 3% stop
    const stopPrice = Number(Math.max(minStop, Math.min(maxStop, rawStop)).toFixed(2));
    const stopDistPct = ((fillPrice - stopPrice) / fillPrice) * 100;

    // Position Sizing (Fractional Shares)
    const stats = computeStats(state);
    const riskDollars = stats.equity * (regimeCfg.riskPct / 100);
    const riskPerShare = Math.max(0.01, fillPrice - stopPrice);
    const sharesByRisk = riskDollars / riskPerShare;
    const maxDollars = Math.min(state.cash * 0.98, stats.equity * (regimeCfg.maxPosPct / 100));
    if (maxDollars < 25) {
      skippedSummary.push({ symbol: cand.symbol, reason: 'Yeterli nakit yok' });
      break;
    }

    const shares = Number(Math.min(sharesByRisk, maxDollars / fillPrice).toFixed(6));
    const notional = shares * fillPrice;
    const fee = notional * comm;
    const totalCost = notional + fee;

    if (totalCost > state.cash || shares <= 0) continue;

    state.cash = Number((state.cash - totalCost).toFixed(4));

    const newPos = {
      id: `pb_${Date.now()}_${cand.symbol}`,
      symbol: cand.symbol,
      tier: cand.tier,
      score: cand.score,
      sector: cand.sector,
      entryDate: ny.dateStr,
      entryTime: new Date().toISOString(),
      entryPrice: fillPrice,
      rawPrice: price,
      shares,
      initialShares: shares,
      costBasis: Number(totalCost.toFixed(4)),
      stopPrice,
      initialStopPrice: stopPrice,
      breakevenArmed: false,
      partialTaken: false,
      realizedPnl: 0,
      livePrice: price,
      livePnl: Number((-fee).toFixed(2)),
      livePnlPct: Number(((-fee / totalCost) * 100).toFixed(2)),
      ema10: cand.ema10,
      ema20: cand.ema20,
      sma50: cand.sma50,
      regimeAtEntry: regime.light,
      topRiskAtEntry: regime.topRisk,
      entryHourNy: ny.hour,
      stopDistPct: Number(stopDistPct.toFixed(2)),
      distEma10Pct: Number(distEma10Pct.toFixed(2)),
      rvolAtEntry: Number(projRvol.toFixed(2)),
      dayChangeAtEntry: q.changePct,
      rangePosAtEntry: Number((rangePos * 100).toFixed(1)),
      mfePct: 0,
      maePct: 0,
      lastUpdatedAt: new Date().toISOString(),
    };

    state.positions.push(newPos);
    openSet.add(cand.symbol);
    if (!state.tradedToday[ny.dateStr]) state.tradedToday[ny.dateStr] = [];
    state.tradedToday[ny.dateStr].push(cand.symbol);
    boughtCount++;

    await Promise.all([
      upsertPaperTrade(buildDbTradePayload(newPos)),
      insertPaperEvent({
        ny_date: ny.dateStr,
        action: 'BUY',
        symbol: cand.symbol,
        tier: cand.tier,
        sector: cand.sector,
        price: fillPrice,
        regime: regime.light,
        rvol: Number(projRvol.toFixed(2)),
        dist_ema10_pct: Number(distEma10Pct.toFixed(2)),
        day_change_pct: q.changePct,
        range_pos: Number((rangePos * 100).toFixed(1)),
        reason: `BUY ${cand.tier} @ $${fillPrice.toFixed(2)} | Stop $${stopPrice.toFixed(2)} (-${stopDistPct.toFixed(1)}%) | $${totalCost.toFixed(2)}`,
      }),
    ]);

    pushDecision(state, {
      action: 'BUY',
      symbol: cand.symbol,
      price: fillPrice,
      detail: `${cand.tier} kırılım (${q.changePct >= 0 ? '+' : ''}${q.changePct.toFixed(1)}%, RVOL ${projRvol.toFixed(1)}x) | Tutar: $${totalCost.toFixed(2)} | Stop: $${stopPrice.toFixed(2)} (-${stopDistPct.toFixed(1)}%)`,
    });

    const updatedStats = computeStats(state);
    await sendOwnerPrivateTelegram(
      `🚀 <b>[🤖 PAPER BOT — YENİ ALIM]</b>\n` +
        `Hisse: <b>${cand.symbol}</b> [${cand.tier} • ${cand.sector}]\n` +
        `Giriş: <b>$${fillPrice.toFixed(2)}</b> (${shares.toFixed(3)} adet ≈ <b>$${totalCost.toFixed(2)}</b>)\n` +
        `Stop: <b>$${stopPrice.toFixed(2)} (-${stopDistPct.toFixed(1)}%)</b> | RVOL: <b>${projRvol.toFixed(1)}x</b>\n` +
        `Piyasa: <b>${regime.light.toUpperCase()}</b> | Kalan Nakit: <b>$${updatedStats.cash.toFixed(2)}</b> (${updatedStats.openCount}/${regimeCfg.maxPositions} pozisyon)`
    );
  }

  // Log up to 5 top rejections per scan only if not already logged recently
  if (skippedSummary.length > 0 && (boughtCount > 0 || force)) {
    for (const s of skippedSummary.slice(0, 5)) {
      pushDecision(state, {
        action: 'SKIP',
        symbol: s.symbol,
        price: null,
        detail: s.reason,
      });
    }
  }

  state.lastScanAt = new Date().toISOString();
  saveState(state);

  return {
    scanned: candidates.length,
    bought: boughtCount,
    regime: regime.light,
    skippedCount: skippedSummary.length,
  };
}

export async function getPaperBotDashboardData() {
  const state = loadState();
  const stats = computeStats(state);
  const regime = getLocalMarketRegime();
  const [allItems, analytics] = await Promise.all([
    loadActiveCandidatesPool(),
    getPaperBotAnalytics(),
  ]);
  const candidates = extractQualifyingQullamaggieCandidates(allItems, state.config.allowedTiers);

  return {
    state,
    stats,
    regime,
    analytics,
    candidatePoolCount: candidates.length,
    candidatesPreview: candidates.slice(0, 25),
    nyTime: getNyTimeInfo(),
  };
}

export function updatePaperBotSettings(payload = {}) {
  const state = loadState();

  if (payload.reset) {
    const newCap = Math.max(100, Number(payload.initialCapital ?? state.config.initialCapital) || 1000);
    const fresh = createFreshState(newCap);
    fresh.config.enabled = payload.enabled !== undefined ? Boolean(payload.enabled) : state.config.enabled;
    saveState(fresh);
    return { state: fresh, stats: computeStats(fresh) };
  }

  if (typeof payload.enabled === 'boolean') {
    state.config.enabled = payload.enabled;
    pushDecision(state, {
      action: payload.enabled ? 'BOT_RESUMED' : 'BOT_PAUSED',
      symbol: 'SYSTEM',
      price: null,
      detail: payload.enabled ? 'Otonom Paper Bot aktif edildi.' : 'Otonom Paper Bot duraklatıldı.',
    });
  }

  if (payload.addCash !== undefined && Number(payload.addCash) !== 0) {
    const delta = Number(payload.addCash);
    if (Number.isFinite(delta) && state.cash + delta >= 0) {
      state.cash = Number((state.cash + delta).toFixed(2));
      state.config.initialCapital = Number((state.config.initialCapital + delta).toFixed(2));
      pushDecision(state, {
        action: 'CAPITAL_UPDATE',
        symbol: 'CASH',
        price: state.config.initialCapital,
        detail: `Sermaye ${delta >= 0 ? '+' : ''}$${delta.toFixed(2)} güncellendi (Yeni toplam sermaye: $${state.config.initialCapital.toFixed(2)})`,
      });
    }
  }

  if (payload.regimes) {
    for (const key of ['green', 'yellow', 'red']) {
      if (payload.regimes[key]) {
        state.config.regimes[key] = {
          ...state.config.regimes[key],
          ...payload.regimes[key],
        };
      }
    }
  }

  saveState(state);
  return { state, stats: computeStats(state) };
}

export async function manualClosePaperPosition(symbol) {
  const sym = String(symbol || '').toUpperCase();
  const state = loadState();
  const pos = state.positions.find((p) => p.symbol === sym);
  if (!pos) return { success: false, error: 'Position not found' };

  const quotes = await fetchLiveQuotes([sym], 1);
  const livePrice = quotes.get(sym)?.price || pos.livePrice || pos.entryPrice;
  const ny = getNyTimeInfo();

  const exec = executeSimulatedSell(state, pos, pos.shares, livePrice, 'MANUAL_CLOSE', ny.dateStr);
  const totalTradePnl = Number((pos.realizedPnl || 0).toFixed(2));
  const totalInitCost = pos.initialShares * pos.entryPrice;
  const totalPnlPct = totalInitCost > 0 ? Number(((totalTradePnl / totalInitCost) * 100).toFixed(2)) : exec.tradePnlPct;
  await Promise.all([
    upsertPaperTrade(
      buildDbTradePayload(pos, {
        status: 'CLOSED',
        exit_ts: new Date().toISOString(),
        exit_date: ny.dateStr,
        exit_price: exec.fillPrice,
        exit_reason: 'MANUAL_CLOSE',
        realized_pnl_usd: totalTradePnl,
        pnl_pct: totalPnlPct,
        r_multiple: exec.rMultiple,
        hold_days: exec.holdDays,
      })
    ),
    insertPaperEvent({
      ny_date: ny.dateStr,
      action: 'MANUAL_CLOSE',
      symbol: sym,
      tier: pos.tier,
      sector: pos.sector,
      price: exec.fillPrice,
      regime: pos.regimeAtEntry,
      reason: `Manual close @ $${exec.fillPrice.toFixed(2)} | P/L: ${totalTradePnl >= 0 ? '+' : ''}$${totalTradePnl.toFixed(2)}`,
    }),
  ]);
  pushDecision(state, {
    action: 'MANUAL_CLOSE',
    symbol: sym,
    price: exec.fillPrice,
    detail: `Manuel kapatıldı ($${exec.fillPrice.toFixed(2)}) | P/L: ${exec.tradePnlUsd >= 0 ? '+' : ''}$${exec.tradePnlUsd.toFixed(2)}`,
  });
  const stats = computeStats(state);
  saveState(state);

  await sendOwnerPrivateTelegram(
    `🖐️ <b>[🤖 PAPER BOT — MANUEL KAPATMA]</b>\n` +
      `Hisse: <b>${sym}</b> @ $${exec.fillPrice.toFixed(2)}\n` +
      `P/L: <b>${exec.tradePnlUsd >= 0 ? '+' : ''}$${exec.tradePnlUsd.toFixed(2)} (${exec.tradePnlPct >= 0 ? '+' : ''}${exec.tradePnlPct.toFixed(1)}%)</b>\n` +
      `Kasa: <b>$${stats.equity.toFixed(2)}</b>`
  );

  return { success: true, exec, stats };
}
