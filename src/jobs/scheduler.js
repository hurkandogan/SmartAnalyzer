import cron from 'node-cron';
import { runCurrencyUpdate } from './currencyUpdate.js';
import { runPortfolioSync } from './portfolioSync.js';
import { runDataMiner } from './dataMiner.js';
import { runMarketWeather } from './marketWeather.js';
import { runMacroCalendarSync } from './macroCalendarSync.js';
import { runEarningsCalendarSync } from './earningsCalendarSync.js';
import { runAnalysisBot } from './analysisBot.js';
import { runMarketStatusSync } from './marketStatusSync.js';
import { runCryptoSync } from './cryptoSync.js';
import { runPositionGuardian, runBreakoutWatcher, getNyTimeInfo } from './intradayGuardian.js';
import { runPaperBotMonitor, runPaperBotEntryScan, isPaperBotEntryWindow } from './paperBot.js';
import { pythonClient } from '../services/pythonClient.js';
import { sendOwnerPrivateTelegram } from '../services/telegram.js';
import { logger, dbLogger } from '../utils/logger.js';

async function checkIbkrGatewayHealth(slotLabel) {
  try {
    const st = await pythonClient.getStatus();
    if (!st?.ibkr_connected) {
      const reason = st?.status === 'error'
        ? 'Python servisine ulaşılamıyor (veya IBKR kapalı)'
        : 'IBKR Gateway / TWS bağlantısı kopuk';
      logger.warn(`[IBKR Watchdog] ${slotLabel}: ${reason}`);
      await sendOwnerPrivateTelegram(
        `⚠️ <b>[IBKR GATEWAY KAPALI]</b> (${slotLabel})\n` +
        `${reason}.\n` +
        `Portföy senkronizasyonu ve gece Data Miner için Gateway'i açmayı unutma!`
      );
    }
  } catch (err) {
    logger.error(`[IBKR Watchdog] Failed: ${err.message}`);
  }
}

/**
 * Starts all cron schedules.
 * All jobs are also exported as standalone functions for manual triggering via API.
 */
export function startScheduler() {
  // ── Live Intraday Position Guardian: every 1 minute Mon-Fri (active only 09:30-16:05 NY, DST-safe) ──
  let guardianBusy = false;
  cron.schedule('* * * * 1-5', async () => {
    if (guardianBusy) return;
    const ny = getNyTimeInfo();
    if (!ny.isMarketOpen) return;
    guardianBusy = true;
    try {
      await runPositionGuardian({ isEodCheck: ny.isEodWindow });
    } catch (error) {
      logger.error(`[CRON] Intraday Position Guardian failed: ${error.message}`);
    } finally {
      guardianBusy = false;
    }
  });

  // ── Autonomous Paper Bot Monitor: every 1 minute Mon-Fri during US hours (100% Local + Private DM) ──
  let paperMonitorBusy = false;
  cron.schedule('* * * * 1-5', async () => {
    if (paperMonitorBusy) return;
    const ny = getNyTimeInfo();
    if (!ny.isMarketOpen) return;
    paperMonitorBusy = true;
    try {
      await runPaperBotMonitor({ isEod: ny.totalMinutes >= 950 && ny.totalMinutes <= 960 });
    } catch (error) {
      logger.error(`[CRON] Paper Bot Monitor failed: ${error.message}`);
    } finally {
      paperMonitorBusy = false;
    }
  });

  // ── Autonomous Paper Bot Entry Scanner: every 5 minutes Mon-Fri (10:30 - 15:45 NY / 16:30 - 21:45 CET) ──
  let paperScanBusy = false;
  cron.schedule('*/5 * * * 1-5', async () => {
    if (paperScanBusy) return;
    const ny = getNyTimeInfo();
    if (!isPaperBotEntryWindow(ny)) return;
    paperScanBusy = true;
    try {
      await runPaperBotEntryScan();
    } catch (error) {
      logger.error(`[CRON] Paper Bot Entry Scan failed: ${error.message}`);
    } finally {
      paperScanBusy = false;
    }
  });

  // ── Live Intraday A+ Breakout Watcher: every 20 minutes Mon-Fri (active only 09:45-15:50 NY) ──
  cron.schedule('*/20 * * * 1-5', async () => {
    const ny = getNyTimeInfo();
    if (!ny.isBreakoutWindow) return;
    try {
      await runBreakoutWatcher();
    } catch (error) {
      logger.error(`[CRON] Intraday Breakout Watcher failed: ${error.message}`);
    }
  });

  // ── Portfolio & Market Status Sync: every 30 minutes, Mon-Fri ──
  cron.schedule('*/30 * * * 1-5', async () => {
    logger.info('[CRON] Portfolio & Market Status Sync triggered');
    try {
      await dbLogger('portfolio-sync', 'info', 'Portfolio Sync triggered');
      
      // Fetch latest currencies before portfolio sync
      try {
        await dbLogger('currency-update', 'info', 'Currency Update triggered from Portfolio Sync');
        await runCurrencyUpdate();
      } catch (err) {
        logger.error(`Currency update before portfolio sync failed: ${err.message}`);
      }
      
      await runPortfolioSync();
      await dbLogger('portfolio-sync', 'success', 'Portfolio Sync completed successfully');
    } catch (error) {
      await dbLogger('portfolio-sync', 'error', `Portfolio Sync failed: ${error.message}`);
    }

    // Live 30-minute Market Status, Breadth & Options Cockpit Sync (QQQ, SPY, RSP, IWM, VIX -> Firebase)
    try {
      await runMarketStatusSync({ syncFirebase: true });
    } catch (err) {
      logger.error(`[CRON] Market Status Sync failed: ${err.message}`);
    }
  });

  // ── Crypto Dashboard & Top-60 Scanner: every 30 minutes, 24/7 (Zero Postgres) ──
  cron.schedule('*/30 * * * *', async () => {
    try {
      await runCryptoSync({ syncFirebase: true });
    } catch (err) {
      logger.error(`[CRON] Crypto Sync failed: ${err.message}`);
    }
  });

  // ── Daily Stock Analysis (Qullamaggie etc): daily at 08:00 ──
  cron.schedule('0 8 * * 1-5', async () => {
    logger.info('[CRON] Analysis Bot triggered');
    try {
      await runAnalysisBot();
    } catch (error) {
      logger.error(`[CRON] Analysis Bot failed: ${error.message}`);
    }
  });

  // ── Currency Update: daily at 08:00 ──
  cron.schedule('0 8 * * *', async () => {
    logger.info('[CRON] Currency Update triggered');
    try {
      await dbLogger('currency-update', 'info', 'Currency Update triggered');
      await runCurrencyUpdate();
      await dbLogger('currency-update', 'success', 'Currency Update completed successfully');
    } catch (error) {
      await dbLogger('currency-update', 'error', `Currency Update failed: ${error.message}`);
    }
  });

  // 5. Candle & Fundamentals Miner (03:00 Server Time)
  cron.schedule('0 3 * * 1-5', async () => {
    logger.info('[CRON] Candle & Fundamentals Miner triggered');
    try {
      await runDataMiner();
    } catch (error) {
      await dbLogger('candle-miner', 'error', `Miner failed: ${error.message}`);
    }
  });

  // ── Market Weather Forecast: 15:15 Mon-Fri (Pre-market TR/DE) ──
  cron.schedule('15 15 * * 1-5', async () => {
    logger.info('[CRON] Market Weather Forecast triggered');
    try {
      await runMarketWeather();
    } catch (error) {
      await dbLogger('market-weather', 'error', `Market Weather failed: ${error.message}`);
    }
  });



  // ── Macro Calendar Sync: every Monday at 08:00 ──
  cron.schedule('0 8 * * 1', async () => {
    logger.info('[CRON] Macro Calendar Sync triggered');
    try {
      await runMacroCalendarSync();
    } catch (error) {
      logger.error(`[CRON] Macro Calendar Sync failed: ${error.message}`);
    }
  });

  // ── Earnings Calendar Sync: daily at 07:00 ──
  cron.schedule('0 7 * * *', async () => {
    logger.info('[CRON] Earnings Calendar Sync triggered');
    try {
      await runEarningsCalendarSync();
    } catch (error) {
      logger.error(`[CRON] Earnings Calendar Sync failed: ${error.message}`);
    }
  });

  // ── IBKR Gateway Health Watchdog: 15:35 (US open) & 22:30 (pre-overnight miner), Mon-Fri (Private DM only) ──
  cron.schedule('35 15 * * 1-5', () => checkIbkrGatewayHealth('US Açılış 15:35'));
  cron.schedule('30 22 * * 1-5', () => checkIbkrGatewayHealth('Kapanış / Gece Öncesi 22:30'));

  logger.info('Scheduler started — 10 jobs registered (incl. Intraday Guardian, Paper Bot & IBKR Watchdog)');
}

export { runPortfolioSync, runCurrencyUpdate, runDataMiner, runMarketWeather, runMacroCalendarSync, runEarningsCalendarSync, runAnalysisBot, runPositionGuardian, runBreakoutWatcher };
