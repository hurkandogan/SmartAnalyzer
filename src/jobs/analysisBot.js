import { exec, spawn } from 'child_process';
import util from 'util';
import path from 'path';
import { logger, dbLogger } from '../utils/logger.js';
import { getDb } from '../services/firebase.js';
import { computeConviction, buildSectorLeadershipMap } from '../utils/convictionRanker.js';
import { sendPublicTelegram } from '../services/telegram.js';
import pkg from 'pg';

const { Pool } = pkg;
const execPromise = util.promisify(exec);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

const pythonEnv = path.resolve(process.cwd(), 'python/.venv/bin/python');

export async function runAnalysisBot() {
  logger.info('[AnalysisBot] Starting daily analysis jobs...');
  try {
    await dbLogger('analysis-bot', 'info', 'Started analysis jobs');

    // 1. RUN FUNDAMENTALS SCRIPT
    const fundScript = path.resolve(process.cwd(), 'python/jobs/fundamentals_job.py');
    logger.info(`[AnalysisBot] Running Python Fundamentals script: ${fundScript}`);
    
    await new Promise((resolve, reject) => {
      let pyProcess = spawn(pythonEnv, [fundScript], {
        env: { ...process.env, PYTHONUNBUFFERED: '1' }
      });
      
      pyProcess.on('error', (err) => {
        logger.warn(`Failed with venv, trying global python: ${err.message}`);
        pyProcess = spawn('python3', [fundScript], {
          env: { ...process.env, PYTHONUNBUFFERED: '1' }
        });
        setupListeners(pyProcess, 'Python Fund');
      });
      
      if (pyProcess.pid) {
        setupListeners(pyProcess, 'Python Fund');
      }
      
      function setupListeners(child, tag) {
        child.stdout.on('data', (data) => {
          const lines = data.toString().split('\n').filter(Boolean);
          for (const line of lines) {
             logger.info(`[${tag}] ${line}`);
          }
        });
        child.stderr.on('data', (data) => {
          const lines = data.toString().split('\n').filter(Boolean);
          for (const line of lines) {
             logger.info(`[${tag}] ${line}`);
          }
        });
        child.on('close', (code) => {
          if (code !== 0) reject(new Error(`${tag} script exited with code ${code}`));
          else resolve();
        });
      }
    });
    logger.info(`[AnalysisBot] Python Fundamentals script finished successfully.`);

    // 2. RUN QULLAMAGGIE SCRIPT
    const pythonScript = path.resolve(process.cwd(), 'python/jobs/qullamaggie_job.py');
    logger.info(`[AnalysisBot] Running Python Qullamaggie script: ${pythonScript}`);
    
    await new Promise((resolve, reject) => {
      let pyProcess = spawn(pythonEnv, [pythonScript], {
        env: { ...process.env, PYTHONUNBUFFERED: '1' }
      });
      
      pyProcess.on('error', (err) => {
        logger.warn(`Failed with venv, trying global python: ${err.message}`);
        pyProcess = spawn('python3', [pythonScript], {
          env: { ...process.env, PYTHONUNBUFFERED: '1' }
        });
        setupListeners(pyProcess, 'Python Qulla');
      });
      
      if (pyProcess.pid) {
        setupListeners(pyProcess, 'Python Qulla');
      }
      
      function setupListeners(child, tag) {
        child.stdout.on('data', (data) => {
          const lines = data.toString().split('\n').filter(Boolean);
          for (const line of lines) {
             logger.info(`[${tag}] ${line}`);
             if (line.includes('Score:') || line.includes('Analyzing')) {
               dbLogger('analysis-bot', 'info', line.trim());
             }
          }
        });

        child.stderr.on('data', (data) => {
          const lines = data.toString().split('\n').filter(Boolean);
          for (const line of lines) {
             logger.info(`[${tag}] ${line}`);
             if (line.includes('Score:') || line.includes('Analyzing')) {
               const cleanLine = line.replace(/.*\[INFO\] qullamaggie_job:\s*/, '').trim();
               dbLogger('analysis-bot', 'info', cleanLine);
             }
          }
        });

        child.on('close', (code) => {
          if (code !== 0) reject(new Error(`${tag} script exited with code ${code}`));
          else resolve();
        });
      }
    });
    logger.info(`[AnalysisBot] Python Qullamaggie script finished successfully.`);

    // 3. RUN EARLY SURF SCRIPT
    const earlySurfScript = path.resolve(process.cwd(), 'python/jobs/early_surf_job.py');
    logger.info(`[AnalysisBot] Running Python Early Surf script: ${earlySurfScript}`);
    
    await new Promise((resolve, reject) => {
      let pyProcess = spawn(pythonEnv, [earlySurfScript], {
        env: { ...process.env, PYTHONUNBUFFERED: '1' }
      });
      
      pyProcess.on('error', (err) => {
        logger.warn(`Failed with venv, trying global python: ${err.message}`);
        pyProcess = spawn('python3', [earlySurfScript], {
          env: { ...process.env, PYTHONUNBUFFERED: '1' }
        });
        setupListeners(pyProcess, 'Python EarlySurf');
      });
      
      if (pyProcess.pid) {
        setupListeners(pyProcess, 'Python EarlySurf');
      }
      
      function setupListeners(child, tag) {
        child.stdout.on('data', (data) => {
          const lines = data.toString().split('\n').filter(Boolean);
          for (const line of lines) {
             logger.info(`[${tag}] ${line}`);
             if (line.includes('CANDIDATE') || line.includes('WATCH')) {
               dbLogger('analysis-bot', 'info', line.trim());
             }
          }
        });

        child.stderr.on('data', (data) => {
          const lines = data.toString().split('\n').filter(Boolean);
          for (const line of lines) {
             logger.info(`[${tag}] ${line}`);
          }
        });

        child.on('close', (code) => {
          if (code !== 0) reject(new Error(`${tag} script exited with code ${code}`));
          else resolve();
        });
      }
    });
    logger.info(`[AnalysisBot] Python Early Surf script finished successfully.`);

    // 4. RUN EPISODIC PIVOT (POST-EP) SCRIPT
    const epScript = path.resolve(process.cwd(), 'python/jobs/episodic_pivot_job.py');
    logger.info(`[AnalysisBot] Running Python Episodic Pivot script: ${epScript}`);

    await new Promise((resolve, reject) => {
      let pyProcess = spawn(pythonEnv, [epScript], {
        env: { ...process.env, PYTHONUNBUFFERED: '1' }
      });

      pyProcess.on('error', (err) => {
        logger.warn(`Failed with venv, trying global python: ${err.message}`);
        pyProcess = spawn('python3', [epScript], {
          env: { ...process.env, PYTHONUNBUFFERED: '1' }
        });
        setupListeners(pyProcess, 'Python EP');
      });

      if (pyProcess.pid) {
        setupListeners(pyProcess, 'Python EP');
      }

      function setupListeners(child, tag) {
        child.stdout.on('data', (data) => {
          const lines = data.toString().split('\n').filter(Boolean);
          for (const line of lines) {
            logger.info(`[${tag}] ${line}`);
            if (line.includes('EP CANDIDATE') || line.includes('EP WATCH')) {
              dbLogger('analysis-bot', 'info', line.trim());
            }
          }
        });
        child.stderr.on('data', (data) => {
          const lines = data.toString().split('\n').filter(Boolean);
          for (const line of lines) {
            logger.info(`[${tag}] ${line}`);
          }
        });
        child.on('close', (code) => {
          if (code !== 0) reject(new Error(`${tag} script exited with code ${code}`));
          else resolve();
        });
      }
    });
    logger.info(`[AnalysisBot] Python Episodic Pivot script finished successfully.`);

    const res = await syncAnalysisToFirebase();
    await dbLogger('analysis-bot', 'success', `Analysis finished. Processed ${res.total} symbols, synced ${res.synced} active analyses.`);
    
  } catch (error) {
    logger.error(`[AnalysisBot] Job failed: ${error.message}`);
    await dbLogger('analysis-bot', 'error', `Job failed: ${error.message}`);
    throw error;
  }
}

export async function syncAnalysisToFirebase() {
  logger.info('[AnalysisBot] Syncing Postgres results to Firebase...');
  const firestore = getDb();
  const { FieldValue } = await import('firebase-admin/firestore');
  const client = await pool.connect();

  const businessDaysBetween = (d1, d2) => {
    const cur = new Date(`${d1}T00:00:00Z`);
    const end = new Date(`${d2}T00:00:00Z`);
    if (end <= cur) return 0;
    let count = 0;
    while (cur < end) {
      cur.setUTCDate(cur.getUTCDate() + 1);
      const day = cur.getUTCDay();
      if (day !== 0 && day !== 6) count++;
    }
    return count;
  };

  const addBusinessDays = (dateStr, numDays) => {
    const cur = new Date(`${dateStr}T00:00:00Z`);
    let added = 0;
    while (added < numDays) {
      cur.setUTCDate(cur.getUTCDate() + 1);
      const day = cur.getUTCDay();
      if (day !== 0 && day !== 6) added++;
    }
    return cur.toISOString().split('T')[0];
  };

  const calendarDaysBetween = (d1, d2) => {
    const t1 = Date.parse(`${d1}T00:00:00Z`);
    const t2 = Date.parse(`${d2}T00:00:00Z`);
    return Math.round((t2 - t1) / (1000 * 60 * 60 * 24));
  };

  const pctChange = (curr, prev) => {
    if (!prev || prev <= 0 || curr === null || curr === undefined) return null;
    return Number((((curr - prev) / prev) * 100).toFixed(2));
  };

  try {
    const techRes = await client.query(`
      SELECT symbol, rsi, rs, ema_10, ema_20, sma_50, sma_200, volume, avg_volume, date
      FROM technicals 
      WHERE date >= CURRENT_DATE - INTERVAL '14 days'
      ORDER BY date DESC
    `);

    const scoreRes = await client.query(`
      SELECT symbol, analysis_type, score, status, reason, price, created_at, as_of_date,
             to_char(COALESCE(as_of_date, created_at::date), 'YYYY-MM-DD') as sig_date
      FROM analysis_scores 
      WHERE created_at >= NOW() - INTERVAL '45 days'
      ORDER BY COALESCE(as_of_date, created_at::date) DESC, created_at DESC
    `);

    const fundRes = await client.query(`
      SELECT symbol, pe, peg, date
      FROM fundamentals 
      WHERE date >= CURRENT_DATE - INTERVAL '14 days'
      ORDER BY date DESC
    `);

    const univRes = await client.query(`
      SELECT symbol, sector
      FROM screener_universe
      WHERE is_active = 1
    `);
    const universeSectorMap = new Map();
    for (const r of univRes.rows) {
      if (r.symbol && r.sector) universeSectorMap.set(r.symbol, r.sector);
    }
    const sectorLeadershipMap = buildSectorLeadershipMap();

    // Fetch recent candles (last 45 calendar days = ~30 trading days) for 1D, 1W (5D), 1M (21D) performance
    const candleRes = await client.query(`
      SELECT symbol, to_char(date, 'YYYY-MM-DD') as date, close
      FROM candles
      WHERE date >= CURRENT_DATE - INTERVAL '45 days' AND volume > 0
      ORDER BY symbol, date DESC
    `);

    // Fetch qualifying qullamaggie signals in the last 90 days ordered ASC for wave clustering
    const qullaWavesRes = await client.query(`
      SELECT DISTINCT ON (symbol, COALESCE(as_of_date, created_at::date))
        symbol,
        analysis_type,
        score,
        status,
        reason,
        price,
        created_at,
        as_of_date,
        to_char(COALESCE(as_of_date, created_at::date), 'YYYY-MM-DD') as sig_date
      FROM analysis_scores
      WHERE analysis_type = 'qullamaggie'
        AND status IN ('candidate', 'watch')
        AND score > 0
        AND COALESCE(as_of_date, created_at::date) >= CURRENT_DATE - INTERVAL '90 days'
      ORDER BY symbol, COALESCE(as_of_date, created_at::date) ASC, created_at DESC
    `);

    // Fetch qualifying early_surf signals in the last 90 days ordered ASC for wave clustering
    const earlySurfWavesRes = await client.query(`
      SELECT DISTINCT ON (symbol, COALESCE(as_of_date, created_at::date))
        symbol,
        analysis_type,
        score,
        status,
        reason,
        price,
        created_at,
        as_of_date,
        to_char(COALESCE(as_of_date, created_at::date), 'YYYY-MM-DD') as sig_date
      FROM analysis_scores
      WHERE analysis_type = 'early_surf'
        AND status IN ('candidate', 'watch')
        AND score > 0
        AND COALESCE(as_of_date, created_at::date) >= CURRENT_DATE - INTERVAL '90 days'
      ORDER BY symbol, COALESCE(as_of_date, created_at::date) ASC, created_at DESC
    `);

    const epWavesRes = await client.query(`
      SELECT DISTINCT ON (symbol, COALESCE(as_of_date, created_at::date))
        symbol,
        score,
        status,
        reason,
        price,
        to_char(COALESCE(as_of_date, created_at::date), 'YYYY-MM-DD') as sig_date
      FROM analysis_scores
      WHERE analysis_type = 'episodic_pivot'
        AND status IN ('candidate', 'watch')
        AND score > 0
        AND COALESCE(as_of_date, created_at::date) >= CURRENT_DATE - INTERVAL '90 days'
      ORDER BY symbol, COALESCE(as_of_date, created_at::date) ASC, created_at DESC
    `);

    // Fetch up to the last 5 qualifying analysis dates for fundamentals
    const fundHistoryRes = await client.query(`
      SELECT 
        symbol,
        score,
        status,
        to_char(COALESCE(as_of_date, created_at::date), 'YYYY-MM-DD') as date
      FROM (
        SELECT 
          symbol,
          score,
          status,
          as_of_date,
          created_at,
          ROW_NUMBER() OVER (
            PARTITION BY symbol 
            ORDER BY COALESCE(as_of_date, created_at::date) DESC, created_at DESC
          ) as rn
        FROM analysis_scores
        WHERE analysis_type = 'fundamentals' AND status IN ('pass', 'warn') AND score > 0
      ) sub
      WHERE rn <= 5
      ORDER BY symbol, date DESC;
    `);

    // 1. Build Candles Performance Map (1D, 1W, 1M)
    const candlesBySymbol = new Map();
    for (const r of candleRes.rows) {
      if (!candlesBySymbol.has(r.symbol)) candlesBySymbol.set(r.symbol, []);
      candlesBySymbol.get(r.symbol).push({ date: r.date, close: Number(r.close) });
    }

    const performanceMap = new Map();
    for (const [sym, cList] of candlesBySymbol.entries()) {
      if (cList.length === 0) continue;
      const latestClose = cList[0].close;
      const d1 = cList.length > 1 ? pctChange(latestClose, cList[1].close) : null;
      const w1 =
        cList.length > 5
          ? pctChange(latestClose, cList[5].close)
          : cList.length > 1
            ? pctChange(latestClose, cList[cList.length - 1].close)
            : null;
      const m1 =
        cList.length > 21
          ? pctChange(latestClose, cList[21].close)
          : cList.length > 1
            ? pctChange(latestClose, cList[cList.length - 1].close)
            : null;
      performanceMap.set(sym, {
        d1,
        w1,
        m1,
        latest_price: latestClose,
        latest_date: cList[0].date,
      });
    }

    // 2. Build Technicals & Fundamentals Maps
    const technicalsMap = new Map();
    techRes.rows.forEach((r) => {
      if (!technicalsMap.has(r.symbol)) {
        technicalsMap.set(r.symbol, r);
      }
    });

    const fundamentalsMap = new Map();
    fundRes.rows.forEach((r) => {
      if (!fundamentalsMap.has(r.symbol)) {
        fundamentalsMap.set(r.symbol, r);
      }
    });

    const fundHistoryMap = new Map();
    fundHistoryRes.rows.forEach((r) => {
      if (!fundHistoryMap.has(r.symbol)) fundHistoryMap.set(r.symbol, []);
      fundHistoryMap.get(r.symbol).push({
        date: r.date,
        score: r.score,
        status: r.status,
      });
    });

    const latestScoresMap = new Map();
    let latestGlobalRunDate = new Date().toISOString().split('T')[0];
    let foundMaxDate = null;
    scoreRes.rows.forEach((r) => {
      if (r.analysis_type === 'qullamaggie' && r.sig_date) {
        if (!foundMaxDate || r.sig_date > foundMaxDate) {
          foundMaxDate = r.sig_date;
        }
      }
      if (!latestScoresMap.has(r.symbol)) {
        latestScoresMap.set(r.symbol, {});
      }
      if (!latestScoresMap.get(r.symbol)[r.analysis_type]) {
        latestScoresMap.get(r.symbol)[r.analysis_type] = r;
      }
    });
    if (foundMaxDate) latestGlobalRunDate = foundMaxDate;

    // 3. Cluster Qullamaggie waves per symbol (10 business days cooldown)
    const WAVE_COOLDOWN_DAYS = 10;
    const PAUSE_GRACE_DAYS = 3; // 3 business days before dropping (76.2% of recoveries happen within 3d)
    const DROPPED_RETENTION_CALENDAR_DAYS = 14; // keep in dropped list for 14 calendar days

    const clusterWaves = (signalRows) => {
      const bySym = new Map();
      for (const r of signalRows) {
        if (!bySym.has(r.symbol)) bySym.set(r.symbol, []);
        bySym.get(r.symbol).push(r);
      }
      const latestWaveMap = new Map();
      for (const [sym, sigs] of bySym.entries()) {
        let currentWave = [];
        const waves = [];
        for (const sig of sigs) {
          if (currentWave.length === 0) {
            currentWave.push(sig);
          } else {
            const prevDate = currentWave[currentWave.length - 1].sig_date;
            const bDays = businessDaysBetween(prevDate, sig.sig_date);
            if (bDays <= WAVE_COOLDOWN_DAYS) {
              currentWave.push(sig);
            } else {
              waves.push(currentWave);
              currentWave = [sig];
            }
          }
        }
        if (currentWave.length > 0) waves.push(currentWave);

        if (waves.length > 0) {
          const lastWave = waves[waves.length - 1];
          const firstSig = lastWave[0];
          const lastSig = lastWave[lastWave.length - 1];
          const maxScore = Math.max(...lastWave.map((s) => Number(s.score) || 0));
          const initialStatus = firstSig.status;
          const peakStatus = lastWave.some((s) => s.status === 'candidate') ? 'candidate' : 'watch';
          const upgradedToCandidate = initialStatus === 'watch' && peakStatus === 'candidate';
          const firstCandSig = upgradedToCandidate ? lastWave.find((s) => s.status === 'candidate') : null;
          const upgradeDate = firstCandSig ? firstCandSig.sig_date : null;

          const historyDesc = [...lastWave]
            .reverse()
            .slice(0, 5)
            .map((s) => ({
              date: s.sig_date,
              score: Number(s.score) || 0,
              status: s.status,
            }));

          const prevSig = lastWave.length >= 2 ? lastWave[lastWave.length - 2] : null;
          const prevGapBizDays = prevSig ? businessDaysBetween(prevSig.sig_date, lastSig.sig_date) : 0;
          const reclaimedPauseDays =
            prevGapBizDays >= 2 && prevGapBizDays <= PAUSE_GRACE_DAYS + 1 ? prevGapBizDays - 1 : 0;

          latestWaveMap.set(sym, {
            wave_number: waves.length,
            wave_start_date: firstSig.sig_date,
            wave_last_date: lastSig.sig_date,
            wave_active_days: lastWave.length,
            wave_max_score: maxScore,
            wave_initial_status: initialStatus,
            wave_peak_status: peakStatus,
            upgraded_to_candidate: upgradedToCandidate,
            upgrade_date: upgradeDate,
            reclaimed_pause_days: reclaimedPauseDays,
            last_qualifying_row: lastSig,
            history: historyDesc,
          });
        }
      }
      return latestWaveMap;
    };

    const latestWaveBySym = clusterWaves(qullaWavesRes.rows);
    const latestEarlySurfWaveBySym = clusterWaves(earlySurfWavesRes.rows);
    const latestEpWaveBySym = clusterWaves(epWavesRes.rows);

    const allSymbols = new Set([
      ...technicalsMap.keys(),
      ...latestScoresMap.keys(),
      ...fundamentalsMap.keys(),
      ...latestWaveBySym.keys(),
      ...latestEarlySurfWaveBySym.keys(),
      ...latestEpWaveBySym.keys(),
    ]);

    let syncedAnalysisCount = 0;
    let pausedAnalysisCount = 0;
    let syncedEarlySurfCount = 0;
    let syncedEpCount = 0;
    const droppedAnalysesList = [];
    const activeAnalysesList = [];
    const reclaimedAlerts = [];

    let batch = firestore.batch();
    let opCount = 0;

    for (const sym of allSymbols) {
      const docRef = firestore.collection('assets').doc(sym);
      const data = {};

      if (technicalsMap.has(sym)) {
        data.technicals = technicalsMap.get(sym);
      }

      if (fundamentalsMap.has(sym)) {
        data.fundamentals = fundamentalsMap.get(sym);
      }

      const latestScores = latestScoresMap.get(sym) || {};
      const latestQulla = latestScores['qullamaggie'];
      const latestEarlySurf = latestScores['early_surf'];
      const latestEp = latestScores['episodic_pivot'];
      const latestFund = latestScores['fundamentals'];
      const waveInfo = latestWaveBySym.get(sym);
      const earlySurfWaveInfo = latestEarlySurfWaveBySym.get(sym);
      const epWaveInfo = latestEpWaveBySym.get(sym);
      const perf = performanceMap.get(sym) || { d1: null, w1: null, m1: null, latest_price: null };
      const univSector = universeSectorMap.get(sym) || null;

      const latestClose = perf.latest_price ?? null;
      const techEma10 = Number(data.technicals?.ema_10) || 0;
      const techEma20 = Number(data.technicals?.ema_20) || 0;
      const techSma50 = Number(data.technicals?.sma_50) || 0;

      // Hard Invalidation (Anında Eleme): Trend/MA yapısı bozulduysa 3 gün grace beklemeden düşür
      const isQullaTrendBroken = Boolean(
        latestClose &&
          ((techSma50 > 0 && latestClose < techSma50) ||
            (techEma20 > 0 && latestClose < techEma20 * 0.97) ||
            (techEma10 > 0 && techEma20 > 0 && techEma10 < techEma20 * 0.985))
      );

      const isEarlySurfTrendBroken = Boolean(
        latestClose &&
          ((techSma50 > 0 && latestClose < techSma50 * 0.98) ||
            (techEma20 > 0 && latestClose < techEma20 * 0.97) ||
            (techEma10 > 0 && techEma20 > 0 && techEma10 < techEma20))
      );

      // Qullamaggie Lifecycle
      const isTodayQualifyingQulla =
        latestQulla &&
        (latestQulla.status === 'candidate' || latestQulla.status === 'watch') &&
        Number(latestQulla.score) > 0 &&
        latestQulla.sig_date === latestGlobalRunDate;

      const missedBusinessDaysQulla = waveInfo
        ? businessDaysBetween(waveInfo.wave_last_date, latestGlobalRunDate)
        : 999;

      const isQullaActiveOrPaused =
        waveInfo &&
        (isTodayQualifyingQulla ||
          (!isQullaTrendBroken && missedBusinessDaysQulla >= 0 && missedBusinessDaysQulla <= PAUSE_GRACE_DAYS));

      // Early Surf Lifecycle
      const isTodayQualifyingEarlySurf =
        latestEarlySurf &&
        (latestEarlySurf.status === 'candidate' || latestEarlySurf.status === 'watch') &&
        Number(latestEarlySurf.score) > 0 &&
        latestEarlySurf.sig_date === latestGlobalRunDate;

      const missedBusinessDaysEarlySurf = earlySurfWaveInfo
        ? businessDaysBetween(earlySurfWaveInfo.wave_last_date, latestGlobalRunDate)
        : 999;

      const isEarlySurfActiveOrPausedRaw =
        earlySurfWaveInfo &&
        (isTodayQualifyingEarlySurf ||
          (!isEarlySurfTrendBroken && missedBusinessDaysEarlySurf >= 0 && missedBusinessDaysEarlySurf <= PAUSE_GRACE_DAYS));

      // Pre-compute Early Surf conviction and filter out low-performing Tier B/C setups
      let earlySurfPrepared = null;
      if (isEarlySurfActiveOrPausedRaw) {
        const esLifecycleStatus = isTodayQualifyingEarlySurf || missedBusinessDaysEarlySurf === 0 ? 'active' : 'paused';
        const baseESRow = isTodayQualifyingEarlySurf ? latestEarlySurf : earlySurfWaveInfo.last_qualifying_row;
        const effectivePrice =
          perf.latest_price ??
          (latestEarlySurf?.price ? Number(latestEarlySurf.price) : Number(baseESRow.price) || 0);

        let parsedReason = baseESRow.reason;
        if (typeof parsedReason === 'string') {
          try {
            parsedReason = JSON.parse(parsedReason);
          } catch {}
        }

        const esConviction = computeConviction({
          analysisType: 'early_surf',
          status: baseESRow.status,
          score: baseESRow.score,
          price: effectivePrice,
          reason: parsedReason,
          fundScore: latestFund?.score || 0,
          fundReason: latestFund?.reason || {},
          universeSector: univSector,
          lifecycleStatus: esLifecycleStatus,
          upgradedToCandidate: earlySurfWaveInfo.upgraded_to_candidate,
          sectorLeadershipMap,
        });

        if (esConviction.tier === 'A+' || esConviction.tier === 'A') {
          earlySurfPrepared = {
            esLifecycleStatus,
            baseESRow,
            effectivePrice,
            parsedReason,
            esConviction,
          };
        }
      }

      const isEarlySurfActiveOrPaused = Boolean(earlySurfPrepared);

      // Episodic Pivot (Post-EP) Lifecycle
      const isTodayQualifyingEp =
        latestEp &&
        (latestEp.status === 'candidate' || latestEp.status === 'watch') &&
        Number(latestEp.score) > 0 &&
        latestEp.sig_date === latestGlobalRunDate;

      const missedBusinessDaysEp = epWaveInfo
        ? businessDaysBetween(epWaveInfo.wave_last_date, latestGlobalRunDate)
        : 999;

      let epPrepared = null;
      if (epWaveInfo && (isTodayQualifyingEp || (missedBusinessDaysEp >= 0 && missedBusinessDaysEp <= PAUSE_GRACE_DAYS))) {
        const epLifecycleStatus = isTodayQualifyingEp || missedBusinessDaysEp === 0 ? 'active' : 'paused';
        const baseEpRow = isTodayQualifyingEp ? latestEp : epWaveInfo.last_qualifying_row;
        const effectivePrice =
          perf.latest_price ??
          (latestEp?.price ? Number(latestEp.price) : Number(baseEpRow.price) || 0);

        let parsedEpReason = baseEpRow.reason;
        if (typeof parsedEpReason === 'string') {
          try {
            parsedEpReason = JSON.parse(parsedEpReason);
          } catch {}
        }

        const epLow = Number(parsedEpReason?.metrics?.ep_low || 0);
        const isEpBroken = Boolean(latestClose && epLow > 0 && latestClose < epLow * 0.99);

        if (isTodayQualifyingEp || !isEpBroken) {
          const epConviction = computeConviction({
            analysisType: 'episodic_pivot',
            status: baseEpRow.status,
            score: baseEpRow.score,
            price: effectivePrice,
            reason: parsedEpReason,
            fundScore: latestFund?.score || 0,
            fundReason: latestFund?.reason || {},
            universeSector: univSector,
            lifecycleStatus: epLifecycleStatus,
            upgradedToCandidate: epWaveInfo.upgraded_to_candidate,
            sectorLeadershipMap,
          });

          epPrepared = {
            epLifecycleStatus,
            baseEpRow,
            effectivePrice,
            parsedEpReason,
            epConviction,
          };
        }
      }

      const isEpActiveOrPaused = Boolean(epPrepared);

      if (isQullaActiveOrPaused || isEarlySurfActiveOrPaused || isEpActiveOrPaused) {
        data.analysis = {
          sector: univSector,
          performance: {
            d1: perf.d1,
            w1: perf.w1,
            m1: perf.m1,
          },
        };

        // Attach Qullamaggie if active or paused
        if (isQullaActiveOrPaused) {
          const lifecycleStatus = isTodayQualifyingQulla || missedBusinessDaysQulla === 0 ? 'active' : 'paused';
          if (lifecycleStatus === 'paused') pausedAnalysisCount++;
          syncedAnalysisCount++;

          const baseQullaRow = isTodayQualifyingQulla ? latestQulla : waveInfo.last_qualifying_row;
          const effectivePrice =
            perf.latest_price ??
            (latestQulla?.price ? Number(latestQulla.price) : Number(baseQullaRow.price) || 0);

          const qConviction = computeConviction({
            analysisType: 'qullamaggie',
            status: baseQullaRow.status,
            score: baseQullaRow.score,
            price: effectivePrice,
            reason: baseQullaRow.reason,
            fundScore: latestFund?.score || 0,
            fundReason: latestFund?.reason || {},
            universeSector: univSector,
            lifecycleStatus,
            upgradedToCandidate: waveInfo.upgraded_to_candidate,
            sectorLeadershipMap,
          });

          const qReclaimedToday =
            lifecycleStatus === 'active' &&
            waveInfo.wave_last_date === latestGlobalRunDate &&
            waveInfo.reclaimed_pause_days > 0;

          if (qReclaimedToday && (qConviction.tier === 'A+' || qConviction.tier === 'A')) {
            reclaimedAlerts.push({
              symbol: sym,
              type: 'Qullamaggie',
              tier: qConviction.tier,
              status: baseQullaRow.status,
              pauseDays: waveInfo.reclaimed_pause_days,
              price: effectivePrice,
              stop: qConviction.suggested_stop,
            });
          }

          data.analysis.qullamaggie = {
            ...baseQullaRow,
            price: effectivePrice,
            sector: qConviction.sector,
            conviction: qConviction,
            conviction_score: qConviction.score,
            conviction_tier: qConviction.tier,
            suggested_stop: qConviction.suggested_stop,
            risk_pct: qConviction.risk_pct,
            lifecycle_status: lifecycleStatus,
            paused_days: lifecycleStatus === 'paused' ? missedBusinessDaysQulla : 0,
            max_pause_days: PAUSE_GRACE_DAYS,
            reclaimed_from_pause: qReclaimedToday,
            reclaimed_pause_days: qReclaimedToday ? waveInfo.reclaimed_pause_days : 0,
            wave_start_date: waveInfo.wave_start_date,
            wave_last_date: waveInfo.wave_last_date,
            wave_active_days: waveInfo.wave_active_days,
            wave_max_score: waveInfo.wave_max_score,
            wave_initial_status: waveInfo.wave_initial_status,
            wave_peak_status: waveInfo.wave_peak_status,
            upgraded_to_candidate: waveInfo.upgraded_to_candidate,
            upgrade_date: waveInfo.upgrade_date,
            wave_number: waveInfo.wave_number,
            history: waveInfo.history,
            history_dates: waveInfo.history.map((h) => h.date),
            performance: {
              d1: perf.d1,
              w1: perf.w1,
              m1: perf.m1,
            },
          };

          if (data.technicals) data.analysis.qullamaggie.technicals = data.technicals;
          if (data.fundamentals) data.analysis.qullamaggie.fundamentals = data.fundamentals;
        } else {
          data.analysis.qullamaggie = FieldValue.delete();
        }

        // Attach Early Surf if active or paused (A+ and A tiers only)
        if (earlySurfPrepared) {
          syncedEarlySurfCount++;
          const { esLifecycleStatus, baseESRow, effectivePrice, parsedReason, esConviction } = earlySurfPrepared;
          const esReclaimedToday =
            esLifecycleStatus === 'active' &&
            earlySurfWaveInfo.wave_last_date === latestGlobalRunDate &&
            earlySurfWaveInfo.reclaimed_pause_days > 0;

          if (esReclaimedToday) {
            reclaimedAlerts.push({
              symbol: sym,
              type: 'Early Surf',
              tier: esConviction.tier,
              status: baseESRow.status,
              pauseDays: earlySurfWaveInfo.reclaimed_pause_days,
              price: effectivePrice,
              stop: parsedReason?.trade_params?.suggested_stop || esConviction.suggested_stop || null,
            });
          }

          data.analysis.early_surf = {
            ...baseESRow,
            reason: parsedReason,
            price: effectivePrice,
            sector: esConviction.sector,
            conviction: esConviction,
            conviction_score: esConviction.score,
            conviction_tier: esConviction.tier,
            lifecycle_status: esLifecycleStatus,
            paused_days: esLifecycleStatus === 'paused' ? missedBusinessDaysEarlySurf : 0,
            max_pause_days: PAUSE_GRACE_DAYS,
            reclaimed_from_pause: esReclaimedToday,
            reclaimed_pause_days: esReclaimedToday ? earlySurfWaveInfo.reclaimed_pause_days : 0,
            wave_start_date: earlySurfWaveInfo.wave_start_date,
            wave_last_date: earlySurfWaveInfo.wave_last_date,
            wave_active_days: earlySurfWaveInfo.wave_active_days,
            wave_max_score: earlySurfWaveInfo.wave_max_score,
            wave_initial_status: earlySurfWaveInfo.wave_initial_status,
            wave_peak_status: earlySurfWaveInfo.wave_peak_status,
            upgraded_to_candidate: earlySurfWaveInfo.upgraded_to_candidate,
            upgrade_date: earlySurfWaveInfo.upgrade_date,
            wave_number: earlySurfWaveInfo.wave_number,
            history: earlySurfWaveInfo.history,
            history_dates: earlySurfWaveInfo.history.map((h) => h.date),
            suggested_stop: parsedReason?.trade_params?.suggested_stop || esConviction.suggested_stop || null,
            risk_pct: parsedReason?.trade_params?.risk_pct || esConviction.risk_pct || null,
            performance: {
              d1: perf.d1,
              w1: perf.w1,
              m1: perf.m1,
            },
          };

          if (data.technicals) data.analysis.early_surf.technicals = data.technicals;
          if (data.fundamentals) data.analysis.early_surf.fundamentals = data.fundamentals;
        } else {
          data.analysis.early_surf = FieldValue.delete();
        }

        // Attach Episodic Pivot (Post-EP) if active or paused
        if (epPrepared) {
          syncedEpCount++;
          const { epLifecycleStatus, baseEpRow, effectivePrice, parsedEpReason, epConviction } = epPrepared;
          const epReclaimedToday =
            epLifecycleStatus === 'active' &&
            epWaveInfo.wave_last_date === latestGlobalRunDate &&
            epWaveInfo.reclaimed_pause_days > 0;

          data.analysis.episodic_pivot = {
            ...baseEpRow,
            reason: parsedEpReason,
            price: effectivePrice,
            sector: epConviction.sector,
            conviction: epConviction,
            conviction_score: epConviction.score,
            conviction_tier: epConviction.tier,
            lifecycle_status: epLifecycleStatus,
            paused_days: epLifecycleStatus === 'paused' ? missedBusinessDaysEp : 0,
            max_pause_days: PAUSE_GRACE_DAYS,
            reclaimed_from_pause: epReclaimedToday,
            reclaimed_pause_days: epReclaimedToday ? epWaveInfo.reclaimed_pause_days : 0,
            wave_start_date: epWaveInfo.wave_start_date,
            wave_last_date: epWaveInfo.wave_last_date,
            wave_active_days: epWaveInfo.wave_active_days,
            wave_max_score: epWaveInfo.wave_max_score,
            wave_initial_status: epWaveInfo.wave_initial_status,
            wave_peak_status: epWaveInfo.wave_peak_status,
            upgraded_to_candidate: epWaveInfo.upgraded_to_candidate,
            upgrade_date: epWaveInfo.upgrade_date,
            wave_number: epWaveInfo.wave_number,
            history: epWaveInfo.history,
            history_dates: epWaveInfo.history.map((h) => h.date),
            suggested_stop: parsedEpReason?.trade_params?.suggested_stop || epConviction.suggested_stop || null,
            risk_pct: parsedEpReason?.trade_params?.risk_pct || epConviction.risk_pct || null,
            performance: {
              d1: perf.d1,
              w1: perf.w1,
              m1: perf.m1,
            },
          };

          if (data.technicals) data.analysis.episodic_pivot.technicals = data.technicals;
          if (data.fundamentals) data.analysis.episodic_pivot.fundamentals = data.fundamentals;
        } else {
          data.analysis.episodic_pivot = FieldValue.delete();
        }

        if (latestFund) {
          const fHist = fundHistoryMap.get(sym) || [];
          data.analysis.fundamentals = {
            ...latestFund,
            history: fHist,
            history_dates: fHist.map((h) => h.date),
          };
          if (data.technicals) data.analysis.fundamentals.technicals = data.technicals;
          if (data.fundamentals) data.analysis.fundamentals.fundamentals = data.fundamentals;
        }

        data.analysis.history = {
          qullamaggie: waveInfo?.history || [],
          early_surf: earlySurfWaveInfo?.history || [],
          episodic_pivot: epWaveInfo?.history || [],
          fundamentals: fundHistoryMap.get(sym) || [],
        };

        data.updated_at = new Date();
        data.analysis_timestamp = new Date();
        batch.set(docRef, data, { merge: true });
        activeAnalysesList.push({ symbol: sym, ...data });
      } else {
        // Check if this symbol dropped within the last 14 calendar days (grace expired OR trend broken)
        const isImmediateTrendDrop = Boolean(
          waveInfo && !isTodayQualifyingQulla && isQullaTrendBroken && missedBusinessDaysQulla >= 0 && missedBusinessDaysQulla <= PAUSE_GRACE_DAYS
        );
        if (waveInfo && (missedBusinessDaysQulla > PAUSE_GRACE_DAYS || isImmediateTrendDrop)) {
          const droppedDate = isImmediateTrendDrop
            ? latestGlobalRunDate
            : addBusinessDays(waveInfo.wave_last_date, PAUSE_GRACE_DAYS + 1);
          const daysSinceDropped = calendarDaysBetween(droppedDate, latestGlobalRunDate);
          if (daysSinceDropped >= 0 && daysSinceDropped <= DROPPED_RETENTION_CALENDAR_DAYS) {
            let fundSector = null;
            try {
              const r =
                typeof latestFund?.reason === 'string'
                  ? JSON.parse(latestFund.reason)
                  : latestFund?.reason;
              fundSector = r?.sector || null;
            } catch {}

            droppedAnalysesList.push({
              symbol: sym,
              wave_start_date: waveInfo.wave_start_date,
              wave_last_date: waveInfo.wave_last_date,
              dropped_date: droppedDate,
              drop_reason: isImmediateTrendDrop ? 'trend_broken' : 'grace_expired',
              days_since_dropped: daysSinceDropped,
              missed_business_days: missedBusinessDaysQulla,
              wave_active_days: waveInfo.wave_active_days,
              peak_status: waveInfo.wave_peak_status,
              max_score: waveInfo.wave_max_score,
              last_score: Number(waveInfo.last_qualifying_row.score) || 0,
              price: perf.latest_price ?? (Number(waveInfo.last_qualifying_row.price) || null),
              sector: fundSector,
              performance: {
                d1: perf.d1,
                w1: perf.w1,
                m1: perf.m1,
              },
            });
          }
        }

        // Remove active analysis from assets/{sym} (preserving notes and other fields via merge)
        batch.set(
          docRef,
          {
            analysis: FieldValue.delete(),
            updated_at: new Date(),
          },
          { merge: true }
        );
      }

      opCount++;
      if (opCount >= 400) {
        await batch.commit();
        batch = firestore.batch();
        opCount = 0;
      }
    }

    if (opCount > 0) {
      await batch.commit();
    }

    // Build chunked screener/active_analyses cache (3 reads instead of 1,620 reads per page load!)
    try {
      // Preserve existing user notes from assets/{sym} for active symbols only
      const noteMap = new Map();
      for (let i = 0; i < activeAnalysesList.length; i += 100) {
        const refs = activeAnalysesList
          .slice(i, i + 100)
          .map((item) => firestore.collection('assets').doc(item.symbol));
        if (refs.length > 0) {
          const snaps = await firestore.getAll(...refs);
          for (const s of snaps) {
            if (s.exists && Array.isArray(s.data()?.notes) && s.data().notes.length > 0) {
              noteMap.set(s.id, s.data().notes);
            }
          }
        }
      }

      const enrichedActive = activeAnalysesList.map((item) =>
        noteMap.has(item.symbol) ? { ...item, notes: noteMap.get(item.symbol) } : item
      );

      const CHUNK_SIZE = 70;
      const chunkCount = Math.ceil(enrichedActive.length / CHUNK_SIZE);
      const cacheBatch = firestore.batch();
      for (let c = 0; c < chunkCount; c++) {
        const chunkItems = enrichedActive.slice(c * CHUNK_SIZE, (c + 1) * CHUNK_SIZE);
        cacheBatch.set(firestore.collection('screener').doc(`active_analyses_chunk_${c}`), {
          chunk_index: c,
          items: chunkItems,
          updated_at: new Date(),
        });
      }
      cacheBatch.set(firestore.collection('screener').doc('active_analyses_meta'), {
        chunk_count: chunkCount,
        total_count: enrichedActive.length,
        latest_run_date: latestGlobalRunDate,
        updated_at: new Date(),
      });
      await cacheBatch.commit();
      logger.info(
        `[AnalysisBot] Wrote screener/active_analyses cache (${enrichedActive.length} active stocks in ${chunkCount} chunks)`
      );
    } catch (cacheErr) {
      logger.warn(`[AnalysisBot] Failed to write active_analyses cache: ${cacheErr.message}`);
    }

    // Sort dropped analyses by dropped_date DESC (most recently dropped first)
    droppedAnalysesList.sort((a, b) => b.dropped_date.localeCompare(a.dropped_date));

    // Save dropped analyses (2-week retention) to screener/dropped_analyses in Firebase
    await firestore.collection('screener').doc('dropped_analyses').set({
      items: droppedAnalysesList,
      retention_days: DROPPED_RETENTION_CALENDAR_DAYS,
      pause_grace_business_days: PAUSE_GRACE_DAYS,
      latest_run_date: latestGlobalRunDate,
      updated_at: new Date(),
    });

    // Send daily Reclaimed-from-Pause Telegram summary (once per trading date)
    if (reclaimedAlerts.length > 0) {
      try {
        const stateRef = firestore.collection('screener').doc('guardian_state');
        const stateSnap = await stateRef.get();
        const stateData = stateSnap.exists ? stateSnap.data() : {};
        const reclaimSentKey = `reclaimed_${latestGlobalRunDate}`;

        if (!stateData[reclaimSentKey]) {
          // Prioritize A+ first, then A
          reclaimedAlerts.sort((a, b) => (a.tier === 'A+' ? -1 : 1) - (b.tier === 'A+' ? -1 : 1));
          const topReclaimed = reclaimedAlerts.slice(0, 12);
          const lines = topReclaimed.map(
            (r) =>
              `• <b>${r.symbol}</b> [${r.tier} ${r.type}] — <b>${r.pauseDays}g pause'dan döndü</b> ($${Number(r.price || 0).toFixed(2)}` +
              (r.stop ? ` | Stop: $${Number(r.stop).toFixed(2)}` : '') +
              `)`
          );
          const msg =
            `🔄 <b>[PAUSE'DAN DÖNENLER — ${latestGlobalRunDate}]</b>\n\n` +
            lines.join('\n') +
            `\n\n<i>1–3 gün dinlenip tekrar kuralları sağlayan A+/A hisseler.</i>`;
          const ok = await sendPublicTelegram(msg);
          if (ok) {
            await stateRef.set({ [reclaimSentKey]: new Date().toISOString() }, { merge: true });
          }
        }
      } catch (tgErr) {
        logger.warn(`[AnalysisBot] Reclaimed Telegram dispatch failed: ${tgErr.message}`);
      }
    }

    // Refresh Market Status & Options Cockpit in Firebase (screener/market_status)
    try {
      const { runMarketStatusSync } = await import('./marketStatusSync.js');
      await runMarketStatusSync({ syncFirebase: true });
    } catch (msErr) {
      logger.warn(`[AnalysisBot] Market Status sync after analysis bot failed: ${msErr.message}`);
    }

    logger.info(
      `[AnalysisBot] Processed ${allSymbols.size} symbols. Synced ${syncedAnalysisCount} Qullamaggie (${syncedAnalysisCount - pausedAnalysisCount} active, ${pausedAnalysisCount} paused), ${syncedEarlySurfCount} Early Surf, ${syncedEpCount} Episodic Pivots, and ${droppedAnalysesList.length} dropped analyses to Firebase.`
    );
    return {
      total: allSymbols.size,
      synced: syncedAnalysisCount,
      paused: pausedAnalysisCount,
      early_surf: syncedEarlySurfCount,
      episodic_pivot: syncedEpCount,
      dropped: droppedAnalysesList.length,
    };
  } finally {
    client.release();
  }
}
