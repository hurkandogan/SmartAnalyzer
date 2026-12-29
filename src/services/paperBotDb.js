import pkg from 'pg';
import { logger } from '../utils/logger.js';

const { Pool } = pkg;

let pool = null;
let tablesReadyPromise = null;

function getPool() {
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
    });
  }
  return pool;
}

export async function ensurePaperBotTables() {
  if (tablesReadyPromise) return tablesReadyPromise;

  tablesReadyPromise = (async () => {
    const db = getPool();
    await db.query(`
      CREATE TABLE IF NOT EXISTS paper_bot_trades (
        trade_id TEXT PRIMARY KEY,
        symbol VARCHAR(24) NOT NULL,
        tier VARCHAR(8),
        score NUMERIC(6,2),
        sector VARCHAR(80),
        regime_at_entry VARCHAR(16),
        top_risk_at_entry NUMERIC(6,2),
        entry_ts TIMESTAMPTZ NOT NULL,
        entry_date DATE NOT NULL,
        entry_hour_ny INT,
        entry_price NUMERIC(14,4) NOT NULL,
        raw_price NUMERIC(14,4),
        initial_shares NUMERIC(16,6) NOT NULL,
        remaining_shares NUMERIC(16,6) NOT NULL,
        cost_basis NUMERIC(14,4) NOT NULL,
        initial_stop NUMERIC(14,4) NOT NULL,
        current_stop NUMERIC(14,4) NOT NULL,
        stop_dist_pct NUMERIC(8,2),
        ema10_at_entry NUMERIC(14,4),
        ema20_at_entry NUMERIC(14,4),
        sma50_at_entry NUMERIC(14,4),
        dist_ema10_pct NUMERIC(8,2),
        rvol_at_entry NUMERIC(8,2),
        day_change_at_entry NUMERIC(8,2),
        range_pos_at_entry NUMERIC(8,2),
        partial_taken BOOLEAN DEFAULT FALSE,
        breakeven_armed BOOLEAN DEFAULT FALSE,
        status VARCHAR(16) NOT NULL DEFAULT 'OPEN',
        exit_ts TIMESTAMPTZ,
        exit_date DATE,
        exit_price NUMERIC(14,4),
        exit_reason VARCHAR(40),
        realized_pnl_usd NUMERIC(14,2) DEFAULT 0,
        pnl_pct NUMERIC(8,2) DEFAULT 0,
        r_multiple NUMERIC(8,2) DEFAULT 0,
        hold_days INT DEFAULT 0,
        mfe_pct NUMERIC(8,2) DEFAULT 0,
        mae_pct NUMERIC(8,2) DEFAULT 0,
        days_to_mfe INT DEFAULT 0,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      ALTER TABLE paper_bot_trades ADD COLUMN IF NOT EXISTS days_to_mfe INT DEFAULT 0;

      CREATE INDEX IF NOT EXISTS idx_pb_trades_symbol ON paper_bot_trades(symbol);
      CREATE INDEX IF NOT EXISTS idx_pb_trades_status ON paper_bot_trades(status);
      CREATE INDEX IF NOT EXISTS idx_pb_trades_entry_date ON paper_bot_trades(entry_date);

      CREATE TABLE IF NOT EXISTS paper_bot_events (
        id BIGSERIAL PRIMARY KEY,
        ts TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ny_date DATE NOT NULL,
        action VARCHAR(32) NOT NULL,
        symbol VARCHAR(24) NOT NULL,
        tier VARCHAR(8),
        sector VARCHAR(80),
        price NUMERIC(14,4),
        regime VARCHAR(16),
        rvol NUMERIC(8,2),
        dist_ema10_pct NUMERIC(8,2),
        day_change_pct NUMERIC(8,2),
        range_pos NUMERIC(8,2),
        reason TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_pb_events_date_action ON paper_bot_events(ny_date, action);
      CREATE INDEX IF NOT EXISTS idx_pb_events_symbol ON paper_bot_events(symbol);

      CREATE TABLE IF NOT EXISTS paper_bot_equity_daily (
        ny_date DATE PRIMARY KEY,
        equity NUMERIC(14,2) NOT NULL,
        cash NUMERIC(14,2) NOT NULL,
        invested NUMERIC(14,2) NOT NULL,
        open_count INT NOT NULL DEFAULT 0,
        regime VARCHAR(16),
        top_risk NUMERIC(6,2),
        daily_pnl_usd NUMERIC(14,2) DEFAULT 0,
        daily_return_pct NUMERIC(8,2) DEFAULT 0,
        total_return_pct NUMERIC(8,2) DEFAULT 0,
        drawdown_pct NUMERIC(8,2) DEFAULT 0,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);
    logger.info('[PaperBotDB] Postgres analytics tables ready (paper_bot_trades, paper_bot_events, paper_bot_equity_daily).');
  })().catch((err) => {
    tablesReadyPromise = null;
    logger.error(`[PaperBotDB] Failed to ensure tables: ${err.message}`);
    throw err;
  });

  return tablesReadyPromise;
}

export async function upsertPaperTrade(t) {
  try {
    await ensurePaperBotTables();
    const db = getPool();
    await db.query(
      `
      INSERT INTO paper_bot_trades (
        trade_id, symbol, tier, score, sector, regime_at_entry, top_risk_at_entry,
        entry_ts, entry_date, entry_hour_ny, entry_price, raw_price,
        initial_shares, remaining_shares, cost_basis,
        initial_stop, current_stop, stop_dist_pct,
        ema10_at_entry, ema20_at_entry, sma50_at_entry,
        dist_ema10_pct, rvol_at_entry, day_change_at_entry, range_pos_at_entry,
        partial_taken, breakeven_armed, status,
        exit_ts, exit_date, exit_price, exit_reason,
        realized_pnl_usd, pnl_pct, r_multiple, hold_days,
        mfe_pct, mae_pct, days_to_mfe, updated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,
        $8,$9,$10,$11,$12,
        $13,$14,$15,
        $16,$17,$18,
        $19,$20,$21,
        $22,$23,$24,$25,
        $26,$27,$28,
        $29,$30,$31,$32,
        $33,$34,$35,$36,
        $37,$38,$39,NOW()
      )
      ON CONFLICT (trade_id) DO UPDATE SET
        remaining_shares = EXCLUDED.remaining_shares,
        cost_basis = EXCLUDED.cost_basis,
        current_stop = EXCLUDED.current_stop,
        partial_taken = EXCLUDED.partial_taken,
        breakeven_armed = EXCLUDED.breakeven_armed,
        status = EXCLUDED.status,
        exit_ts = COALESCE(EXCLUDED.exit_ts, paper_bot_trades.exit_ts),
        exit_date = COALESCE(EXCLUDED.exit_date, paper_bot_trades.exit_date),
        exit_price = COALESCE(EXCLUDED.exit_price, paper_bot_trades.exit_price),
        exit_reason = COALESCE(EXCLUDED.exit_reason, paper_bot_trades.exit_reason),
        realized_pnl_usd = EXCLUDED.realized_pnl_usd,
        pnl_pct = EXCLUDED.pnl_pct,
        r_multiple = EXCLUDED.r_multiple,
        hold_days = EXCLUDED.hold_days,
        mfe_pct = GREATEST(COALESCE(paper_bot_trades.mfe_pct, 0), COALESCE(EXCLUDED.mfe_pct, 0)),
        mae_pct = LEAST(COALESCE(paper_bot_trades.mae_pct, 0), COALESCE(EXCLUDED.mae_pct, 0)),
        days_to_mfe = CASE
          WHEN COALESCE(EXCLUDED.mfe_pct, 0) > COALESCE(paper_bot_trades.mfe_pct, 0)
            THEN COALESCE(EXCLUDED.days_to_mfe, paper_bot_trades.days_to_mfe, 0)
          ELSE COALESCE(paper_bot_trades.days_to_mfe, 0)
        END,
        updated_at = NOW()
      `,
      [
        t.trade_id,
        t.symbol,
        t.tier || null,
        t.score ?? null,
        t.sector || null,
        t.regime_at_entry || null,
        t.top_risk_at_entry ?? null,
        t.entry_ts || new Date().toISOString(),
        t.entry_date,
        t.entry_hour_ny ?? null,
        t.entry_price,
        t.raw_price ?? t.entry_price,
        t.initial_shares,
        t.remaining_shares ?? t.initial_shares,
        t.cost_basis,
        t.initial_stop,
        t.current_stop ?? t.initial_stop,
        t.stop_dist_pct ?? null,
        t.ema10_at_entry ?? null,
        t.ema20_at_entry ?? null,
        t.sma50_at_entry ?? null,
        t.dist_ema10_pct ?? null,
        t.rvol_at_entry ?? null,
        t.day_change_at_entry ?? null,
        t.range_pos_at_entry ?? null,
        Boolean(t.partial_taken),
        Boolean(t.breakeven_armed),
        t.status || 'OPEN',
        t.exit_ts || null,
        t.exit_date || null,
        t.exit_price ?? null,
        t.exit_reason || null,
        t.realized_pnl_usd ?? 0,
        t.pnl_pct ?? 0,
        t.r_multiple ?? 0,
        t.hold_days ?? 0,
        t.mfe_pct ?? 0,
        t.mae_pct ?? 0,
        t.days_to_mfe ?? 0,
      ]
    );
  } catch (err) {
    logger.warn(`[PaperBotDB] upsertPaperTrade failed for ${t?.symbol}: ${err.message}`);
  }
}

export async function insertPaperEvent(ev) {
  try {
    await ensurePaperBotTables();
    const db = getPool();
    await db.query(
      `
      INSERT INTO paper_bot_events (
        ny_date, action, symbol, tier, sector, price, regime,
        rvol, dist_ema10_pct, day_change_pct, range_pos, reason
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      `,
      [
        ev.ny_date,
        ev.action,
        ev.symbol,
        ev.tier || null,
        ev.sector || null,
        ev.price ?? null,
        ev.regime || null,
        ev.rvol ?? null,
        ev.dist_ema10_pct ?? null,
        ev.day_change_pct ?? null,
        ev.range_pos ?? null,
        ev.reason || null,
      ]
    );
  } catch (err) {
    logger.warn(`[PaperBotDB] insertPaperEvent failed: ${err.message}`);
  }
}

export async function upsertDailyEquity(snap) {
  try {
    await ensurePaperBotTables();
    const db = getPool();
    await db.query(
      `
      INSERT INTO paper_bot_equity_daily (
        ny_date, equity, cash, invested, open_count, regime, top_risk,
        daily_pnl_usd, daily_return_pct, total_return_pct, drawdown_pct, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW())
      ON CONFLICT (ny_date) DO UPDATE SET
        equity = EXCLUDED.equity,
        cash = EXCLUDED.cash,
        invested = EXCLUDED.invested,
        open_count = EXCLUDED.open_count,
        regime = EXCLUDED.regime,
        top_risk = EXCLUDED.top_risk,
        daily_pnl_usd = EXCLUDED.daily_pnl_usd,
        daily_return_pct = EXCLUDED.daily_return_pct,
        total_return_pct = EXCLUDED.total_return_pct,
        drawdown_pct = EXCLUDED.drawdown_pct,
        updated_at = NOW()
      `,
      [
        snap.ny_date,
        snap.equity,
        snap.cash,
        snap.invested,
        snap.open_count ?? 0,
        snap.regime || null,
        snap.top_risk ?? null,
        snap.daily_pnl_usd ?? 0,
        snap.daily_return_pct ?? 0,
        snap.total_return_pct ?? 0,
        snap.drawdown_pct ?? 0,
      ]
    );
  } catch (err) {
    logger.warn(`[PaperBotDB] upsertDailyEquity failed: ${err.message}`);
  }
}

export async function getPaperBotAnalytics() {
  try {
    await ensurePaperBotTables();
    const db = getPool();

    const [
      countsRes,
      mfeMaeRes,
      byTierRes,
      byRegimeRes,
      byExitRes,
      bySectorRes,
      skipReasonsRes,
    ] = await Promise.all([
      db.query(`
        SELECT
          (SELECT COUNT(*)::int FROM paper_bot_trades) AS total_trades,
          (SELECT COUNT(*)::int FROM paper_bot_trades WHERE status = 'CLOSED') AS closed_trades,
          (SELECT COUNT(*)::int FROM paper_bot_events) AS total_events,
          (SELECT COUNT(*)::int FROM paper_bot_events WHERE action = 'SKIP') AS total_skips,
          (SELECT COUNT(*)::int FROM paper_bot_equity_daily) AS total_days
      `),
      db.query(`
        SELECT
          ROUND(AVG(mfe_pct)::numeric, 2) AS avg_mfe_pct,
          ROUND(AVG(mae_pct)::numeric, 2) AS avg_mae_pct,
          ROUND(AVG(hold_days)::numeric, 1) AS avg_hold_days,
          ROUND(AVG(r_multiple)::numeric, 2) AS avg_r_multiple,
          ROUND(AVG(CASE WHEN realized_pnl_usd > 0 THEN mfe_pct END)::numeric, 2) AS avg_win_mfe_pct,
          ROUND(AVG(CASE WHEN realized_pnl_usd <= 0 THEN mae_pct END)::numeric, 2) AS avg_loss_mae_pct
        FROM paper_bot_trades
        WHERE status = 'CLOSED'
      `),
      db.query(`
        SELECT
          COALESCE(tier, 'N/A') AS label,
          COUNT(*)::int AS trades,
          COUNT(*) FILTER (WHERE realized_pnl_usd > 0)::int AS wins,
          ROUND((COUNT(*) FILTER (WHERE realized_pnl_usd > 0)::numeric / NULLIF(COUNT(*),0) * 100), 1) AS win_rate,
          ROUND(SUM(realized_pnl_usd)::numeric, 2) AS total_pnl,
          ROUND(AVG(pnl_pct)::numeric, 2) AS avg_pnl_pct,
          ROUND(AVG(mfe_pct)::numeric, 2) AS avg_mfe_pct,
          ROUND(AVG(mae_pct)::numeric, 2) AS avg_mae_pct
        FROM paper_bot_trades
        WHERE status = 'CLOSED'
        GROUP BY COALESCE(tier, 'N/A')
        ORDER BY total_pnl DESC
      `),
      db.query(`
        SELECT
          COALESCE(UPPER(regime_at_entry), 'N/A') AS label,
          COUNT(*)::int AS trades,
          COUNT(*) FILTER (WHERE realized_pnl_usd > 0)::int AS wins,
          ROUND((COUNT(*) FILTER (WHERE realized_pnl_usd > 0)::numeric / NULLIF(COUNT(*),0) * 100), 1) AS win_rate,
          ROUND(SUM(realized_pnl_usd)::numeric, 2) AS total_pnl,
          ROUND(AVG(pnl_pct)::numeric, 2) AS avg_pnl_pct
        FROM paper_bot_trades
        WHERE status = 'CLOSED'
        GROUP BY COALESCE(UPPER(regime_at_entry), 'N/A')
        ORDER BY total_pnl DESC
      `),
      db.query(`
        SELECT
          COALESCE(exit_reason, 'OTHER') AS label,
          COUNT(*)::int AS trades,
          ROUND(SUM(realized_pnl_usd)::numeric, 2) AS total_pnl,
          ROUND(AVG(pnl_pct)::numeric, 2) AS avg_pnl_pct,
          ROUND(AVG(hold_days)::numeric, 1) AS avg_hold_days
        FROM paper_bot_trades
        WHERE status = 'CLOSED'
        GROUP BY COALESCE(exit_reason, 'OTHER')
        ORDER BY trades DESC
      `),
      db.query(`
        SELECT
          COALESCE(sector, 'Unknown') AS label,
          COUNT(*)::int AS trades,
          COUNT(*) FILTER (WHERE realized_pnl_usd > 0)::int AS wins,
          ROUND(SUM(realized_pnl_usd)::numeric, 2) AS total_pnl,
          ROUND(AVG(pnl_pct)::numeric, 2) AS avg_pnl_pct
        FROM paper_bot_trades
        WHERE status = 'CLOSED'
        GROUP BY COALESCE(sector, 'Unknown')
        ORDER BY total_pnl DESC
        LIMIT 10
      `),
      db.query(`
        SELECT
          SPLIT_PART(reason, '(', 1) AS gate,
          COUNT(*)::int AS count
        FROM paper_bot_events
        WHERE action = 'SKIP' AND reason IS NOT NULL
        GROUP BY SPLIT_PART(reason, '(', 1)
        ORDER BY count DESC
        LIMIT 8
      `),
    ]);

    return {
      counts: countsRes.rows[0] || {},
      mfeMae: mfeMaeRes.rows[0] || {},
      byTier: byTierRes.rows,
      byRegime: byRegimeRes.rows,
      byExitReason: byExitRes.rows,
      bySector: bySectorRes.rows,
      topSkipGates: skipReasonsRes.rows,
    };
  } catch (err) {
    logger.warn(`[PaperBotDB] getPaperBotAnalytics failed: ${err.message}`);
    return null;
  }
}
