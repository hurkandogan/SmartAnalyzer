import { getDb } from '../services/firebase.js';
import { fetchLiveQuotes } from '../services/liveQuotes.js';
import { sendPrivateTelegram, sendPublicTelegram } from '../services/telegram.js';
import { logger } from '../utils/logger.js';

// In-memory 30-minute caches to prevent reading static users & daily EMA/SMA technicals every 60s
const GUARDIAN_CACHE_TTL_MS = 30 * 60 * 1000;
let cachedUsers = null;
let cachedUsersAt = 0;
const techCache = new Map(); // sym -> { technicals, fetchedAt }

async function getCachedUsers(db) {
  const now = Date.now();
  if (cachedUsers && now - cachedUsersAt < GUARDIAN_CACHE_TTL_MS) {
    return cachedUsers;
  }
  const usersSnap = await db.collection('users').get();
  cachedUsers = usersSnap.docs.map((doc) => {
    const userData = doc.data() || {};
    return {
      uid: doc.id,
      displayName: userData.displayName || userData.name || userData.email?.split('@')[0] || 'Trader',
    };
  });
  cachedUsersAt = now;
  return cachedUsers;
}

async function getCachedTechnicals(db, symbols) {
  const now = Date.now();
  const techMap = new Map();
  const toFetch = [];

  for (const sym of symbols) {
    const hit = techCache.get(sym);
    if (hit && now - hit.fetchedAt < GUARDIAN_CACHE_TTL_MS) {
      techMap.set(sym, hit.technicals);
    } else {
      toFetch.push(sym);
    }
  }

  if (toFetch.length > 0) {
    await Promise.all(
      toFetch.map(async (sym) => {
        try {
          const snap = await db.collection('assets').doc(sym).get();
          const technicals = snap.exists ? snap.data()?.technicals || {} : {};
          techCache.set(sym, { technicals, fetchedAt: now });
          techMap.set(sym, technicals);
        } catch {
          techMap.set(sym, {});
        }
      })
    );
  }

  return techMap;
}

/**
 * Returns current New York time info (DST-safe).
 */
export function getNyTimeInfo(now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour === '24' ? 0 : parts.hour);
  const minute = Number(parts.minute);
  const totalMinutes = hour * 60 + minute;
  const isWeekday = !['Sat', 'Sun'].includes(parts.weekday);
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;

  // Regular US market hours: 09:30 (570) to 16:00 (960) NY time
  const isMarketOpen = isWeekday && totalMinutes >= 570 && totalMinutes <= 965;
  const isBreakoutWindow = isWeekday && totalMinutes >= 585 && totalMinutes <= 950; // 09:45 - 15:50 NY
  const isEodWindow = isWeekday && totalMinutes >= 945 && totalMinutes <= 952; // 15:45 - 15:52 NY
  const elapsedMinutes = Math.max(15, Math.min(390, totalMinutes - 570));

  return {
    dateStr,
    hour,
    minute,
    totalMinutes,
    isWeekday,
    isMarketOpen,
    isBreakoutWindow,
    isEodWindow,
    elapsedFraction: elapsedMinutes / 390,
  };
}

/**
 * Layer 1: Live Open Analysis Position Guardian (every 60s during US market hours).
 * Watches ONLY positions opened via the Analysis Desk (users/{uid}/analysis_positions where status === 'OPEN').
 * Sends alerts strictly to each user's private Telegram channel.
 */
export async function runPositionGuardian({ isEodCheck = false, force = false } = {}) {
  const ny = getNyTimeInfo();
  if (!force && !ny.isMarketOpen) {
    return { skipped: true, reason: 'outside_us_market_hours' };
  }

  const db = getDb();
  const users = await getCachedUsers(db);
  if (users.length === 0) return { watched: 0, alertsSent: 0 };

  // 1. Collect all OPEN analysis positions across users
  const userPositions = [];
  const allSymbols = new Set();

  for (const { uid, displayName } of users) {
    const posSnap = await db
      .collection('users')
      .doc(uid)
      .collection('analysis_positions')
      .where('status', '==', 'OPEN')
      .get();

    if (posSnap.empty) continue;

    const openList = [];
    for (const pDoc of posSnap.docs) {
      const p = pDoc.data();
      const sym = String(p.symbol || '').toUpperCase();
      if (!sym) continue;
      allSymbols.add(sym);
      openList.push({ id: pDoc.id, ref: pDoc.ref, ...p, symbol: sym });
    }

    if (openList.length > 0) {
      userPositions.push({ uid, displayName, positions: openList });
    }
  }

  if (allSymbols.size === 0) {
    return { watched: 0, alertsSent: 0 };
  }

  // 2. Fetch live quotes in one lightweight batch (no IBKR load!)
  const quotes = await fetchLiveQuotes([...allSymbols], 8);

  // 3. Fetch technicals (EMA10 / EMA20 / SMA50) for open symbols (30m in-memory cache)
  const techMap = await getCachedTechnicals(db, [...allSymbols]);

  let totalAlerts = 0;

  // 4. Evaluate each user's open analysis positions
  for (const { uid, displayName, positions } of userPositions) {
    const eodLines = [];

    for (const pos of positions) {
      const q = quotes.get(pos.symbol);
      if (!q || !q.price) continue;

      const price = q.price;
      const entry = Number(pos.entry_price) || 0;
      const stop = Number(pos.stop_price) || 0;
      const pnlPct = entry > 0 ? Number((((price - entry) / entry) * 100).toFixed(2)) : 0;
      const tech = techMap.get(pos.symbol) || {};
      const ema10 = Number(tech.ema_10) || 0;
      const ema20 = Number(tech.ema_20) || 0;

      const alerts = { ...(pos.guardian_alerts || {}) };
      let breakevenArmed = Boolean(pos.breakeven_armed);
      let alertsDirty = false;

      // Alert 1: Hard Stop Hit (fires once per stop_price level)
      const stopKey = `STOP_${stop.toFixed(2)}`;
      if (stop > 0 && price <= stop && !alerts[stopKey]) {
        const msg =
          `🔴 <b>[STOP HIT] ${pos.symbol}</b>\n` +
          `Güncel: <b>$${price.toFixed(2)}</b> (Stop: $${stop.toFixed(2)})\n` +
          `Giriş: $${entry.toFixed(2)} | Kâr/Zarar: <b>${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%</b>\n` +
          `Aksiyon: Pozisyonu kontrol et / kapat.`;
        const ok = await sendPrivateTelegram(uid, msg);
        if (ok) {
          alerts[stopKey] = ny.dateStr;
          alertsDirty = true;
          totalAlerts++;
        }
      }

      // Alert 2: Take Profit +8% & Arm Breakeven
      if (pnlPct >= 8.0 && !alerts.TP_8PCT) {
        const msg =
          `🟢 <b>[TAKE PROFIT +8%] ${pos.symbol}</b>\n` +
          `Güncel: <b>$${price.toFixed(2)}</b> (Giriş: $${entry.toFixed(2)} | <b>+${pnlPct.toFixed(2)}%</b>)\n` +
          `Öneri: Pozisyonun <b>%33–50'sini kârla kapat</b>, kalanın stopunu maliyete (<b>$${entry.toFixed(2)}</b>) çek.`;
        const ok = await sendPrivateTelegram(uid, msg);
        if (ok) {
          alerts.TP_8PCT = ny.dateStr;
          breakevenArmed = true;
          alertsDirty = true;
          totalAlerts++;
        }
      }

      // Alert 3: Big Winner +15%
      if (pnlPct >= 15.0 && !alerts.TP_15PCT) {
        const msg =
          `🚀 <b>[BÜYÜK KÂR +15%] ${pos.symbol}</b>\n` +
          `Güncel: <b>$${price.toFixed(2)}</b> (Giriş: $${entry.toFixed(2)} | <b>+${pnlPct.toFixed(2)}%</b>)\n` +
          `Öneri: İkinci kademe kâr alma veya EMA10 kapanış trailing stop'a geç.`;
        const ok = await sendPrivateTelegram(uid, msg);
        if (ok) {
          alerts.TP_15PCT = ny.dateStr;
          breakevenArmed = true;
          alertsDirty = true;
          totalAlerts++;
        }
      }

      // Alert 4: Breakeven Return (after previously hitting +8%)
      if (breakevenArmed && entry > 0 && price <= entry && !alerts.BE_RETURN) {
        const msg =
          `🛡️ <b>[BREAKEVEN UYARISI] ${pos.symbol}</b>\n` +
          `Fiyat giriş maliyetine (<b>$${entry.toFixed(2)}</b>) geri döndü (Güncel: $${price.toFixed(2)}).\n` +
          `Aksiyon: Kârı zarara çevirmemek için kalan pozisyonu koru.`;
        const ok = await sendPrivateTelegram(uid, msg);
        if (ok) {
          alerts.BE_RETURN = ny.dateStr;
          alertsDirty = true;
          totalAlerts++;
        }
      }

      // Alert 5: Climax Extension (+15% above EMA10, once per day)
      const extEma10Pct = ema10 > 0 ? ((price - ema10) / ema10) * 100 : 0;
      const climaxKey = `CLIMAX_${ny.dateStr}`;
      if (extEma10Pct >= 15.0 && pnlPct > 5.0 && !alerts[climaxKey]) {
        const msg =
          `🔥 <b>[AŞIRI UZAMA] ${pos.symbol}</b>\n` +
          `Fiyat EMA10'dan <b>+${extEma10Pct.toFixed(1)}%</b> açıldı ($${price.toFixed(2)} vs EMA10 $${ema10.toFixed(2)}).\n` +
          `Öneri: Kâr kilitleme bölgesi.`;
        const ok = await sendPrivateTelegram(uid, msg);
        if (ok) {
          alerts[climaxKey] = ny.dateStr;
          alertsDirty = true;
          totalAlerts++;
        }
      }

      // Collect EOD Decision line (for 21:45 CET / 15:45 NY closing check)
      if (isEodCheck) {
        const belowStop = stop > 0 && price <= stop;
        const belowEma20 = ema20 > 0 && price < ema20;
        const flag = belowStop
          ? '🔴 STOP ALTI'
          : belowEma20
            ? '⚠️ EMA20 ALTI'
            : pnlPct >= 8
              ? '🟢 KÂR AL BÖLGESİ'
              : '✅ NORMAL';
        eodLines.push(
          `• <b>${pos.symbol}</b>: $${price.toFixed(2)} (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(1)}%) — ${flag}`
        );
      }

      // Persist live price & alert state back to the position document
      const updatePayload = {
        live_price: price,
        live_pnl_pct: pnlPct,
        live_day_change_pct: q.changePct,
        live_updated_at: new Date().toISOString(),
      };
      if (alertsDirty) {
        updatePayload.guardian_alerts = alerts;
        updatePayload.breakeven_armed = breakevenArmed;
      }
      await pos.ref.update(updatePayload);
    }

    // Send 15:45 NY (21:45 CET) Closing Decision Summary once per day
    if (isEodCheck && eodLines.length > 0) {
      const stateRef = db.collection('screener').doc('guardian_state');
      const stateSnap = await stateRef.get();
      const stateData = stateSnap.exists ? stateSnap.data() : {};
      const eodSentKey = `eod_${uid}_${ny.dateStr}`;

      if (force || !stateData[eodSentKey]) {
        const summaryMsg =
          `⏰ <b>Kapanışa 15 Dk — Açık Analiz Pozisyonları (${displayName})</b>\n\n` +
          eodLines.join('\n') +
          `\n\n<i>Not: Kapanış bazlı (EOD) stop kurallarını kontrol et.</i>`;
        const ok = await sendPrivateTelegram(uid, summaryMsg);
        if (ok) {
          await stateRef.set({ [eodSentKey]: new Date().toISOString() }, { merge: true });
          totalAlerts++;
        }
      }
    }
  }

  logger.info(`[Guardian] Checked ${allSymbols.size} open analysis symbols, sent ${totalAlerts} private alert(s).`);
  return { watched: allSymbols.size, alertsSent: totalAlerts };
}

/**
 * Layer 2: Intraday A+ Breakout Watcher (every 20m during US market hours).
 * Does NOT delete or invalidate any setups intraday.
 * Only sends a Public Telegram alert when an active A+ candidate breaks its pivot with volume!
 */
export async function runBreakoutWatcher({ force = false } = {}) {
  const ny = getNyTimeInfo();
  if (!force && !ny.isBreakoutWindow) {
    return { skipped: true, reason: 'outside_breakout_window' };
  }

  const db = getDb();
  const candidates = [];

  // Fast path: read chunked screener/active_analyses cache (~3 reads instead of 1,620 reads!)
  let activeDocs = null;
  const metaSnap = await db.collection('screener').doc('active_analyses_meta').get();
  if (metaSnap.exists) {
    const chunkCount = Number(metaSnap.data()?.chunk_count) || 0;
    const chunkSnaps = await Promise.all(
      Array.from({ length: chunkCount }, (_, i) =>
        db.collection('screener').doc(`active_analyses_chunk_${i}`).get()
      )
    );
    activeDocs = [];
    for (const s of chunkSnaps) {
      if (s.exists && Array.isArray(s.data()?.items)) {
        activeDocs.push(...s.data().items);
      }
    }
  } else {
    const assetsSnap = await db.collection('assets').get();
    activeDocs = assetsSnap.docs.map((doc) => ({ symbol: doc.id, ...doc.data() }));
  }

  for (const d of activeDocs) {
    const sym = d.symbol;
    const q = d.analysis?.qullamaggie;
    const es = d.analysis?.early_surf;
    const avgVol = Number(d.technicals?.avg_volume || 0);

    if (q && q.lifecycle_status === 'active' && q.status === 'candidate' && q.conviction_tier === 'A+') {
      const r = typeof q.reason === 'string' ? JSON.parse(q.reason || '{}') : q.reason || {};
      candidates.push({
        symbol: sym,
        type: 'Qullamaggie',
        pivotHigh: Number(r.pivot_high || 0),
        stop: Number(q.suggested_stop || 0),
        riskPct: Number(q.risk_pct || 0),
        avgVol,
      });
    } else if (es && es.lifecycle_status === 'active' && es.status === 'candidate' && es.conviction_tier === 'A+') {
      candidates.push({
        symbol: sym,
        type: 'Early Surf',
        pivotHigh: 0,
        stop: Number(es.suggested_stop || 0),
        riskPct: Number(es.risk_pct || 0),
        avgVol,
      });
    }
  }

  if (candidates.length === 0) {
    return { checked: 0, breakouts: 0 };
  }

  const stateRef = db.collection('screener').doc('guardian_state');
  const stateSnap = await stateRef.get();
  const stateData = stateSnap.exists ? stateSnap.data() : {};
  const alertedToday = stateData.breakouts?.[ny.dateStr] || {};

  const quotes = await fetchLiveQuotes(
    candidates.map((c) => c.symbol),
    8
  );

  const triggered = [];

  for (const c of candidates) {
    if (alertedToday[c.symbol]) continue;
    const q = quotes.get(c.symbol);
    if (!q || !q.price) continue;

    const projectedVol = ny.elapsedFraction > 0 ? q.volume / ny.elapsedFraction : q.volume;
    const projectedRvol = c.avgVol > 0 ? projectedVol / c.avgVol : 0;

    let isBreakout = false;
    if (c.type === 'Qullamaggie') {
      isBreakout =
        c.pivotHigh > 0 &&
        q.price >= c.pivotHigh &&
        q.changePct >= 2.0 &&
        projectedRvol >= 1.4;
    } else {
      isBreakout = q.changePct >= 3.0 && projectedRvol >= 1.5;
    }

    if (isBreakout) {
      triggered.push({
        ...c,
        price: q.price,
        changePct: q.changePct,
        projectedRvol: Number(projectedRvol.toFixed(1)),
      });
      alertedToday[c.symbol] = new Date().toISOString();
    }
  }

  if (triggered.length > 0) {
    const lines = triggered.map(
      (t) =>
        `• <b>${t.symbol}</b> (${t.type} A+): <b>$${t.price.toFixed(2)}</b> (+${t.changePct.toFixed(1)}% | RVOL ~${t.projectedRvol}x)` +
        (t.stop > 0 ? ` | Stop: $${t.stop.toFixed(2)}` : '')
    );
    const msg =
      `🚀 <b>[CANLI A+ BREAKOUT]</b>\n\n` +
      lines.join('\n') +
      `\n\n<i>Piyasa içi hacimli kırılım tespiti.</i>`;
    await sendPublicTelegram(msg);

    await stateRef.set(
      {
        breakouts: {
          [ny.dateStr]: alertedToday,
        },
        updated_at: new Date().toISOString(),
      },
      { merge: true }
    );
  }

  logger.info(`[BreakoutWatcher] Checked ${candidates.length} A+ candidates, alerted ${triggered.length} breakout(s).`);
  return { checked: candidates.length, breakouts: triggered.length };
}
