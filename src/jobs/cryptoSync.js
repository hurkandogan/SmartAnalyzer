import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { logger, dbLogger } from '../utils/logger.js';
import { getDb, initFirebase } from '../services/firebase.js';

const pythonEnv = path.resolve(process.cwd(), 'python/.venv/bin/python');
const scriptPath = path.resolve(process.cwd(), 'python/jobs/crypto_scanner_job.py');
const cacheFilePath = path.resolve(process.cwd(), 'python/logs/latest_crypto_dashboard.json');

let memoryCache = null;
let inFlightPromise = null;

export function getCachedCryptoDashboard() {
  if (memoryCache) return memoryCache;
  try {
    if (fs.existsSync(cacheFilePath)) {
      const raw = fs.readFileSync(cacheFilePath, 'utf8');
      memoryCache = JSON.parse(raw);
      return memoryCache;
    }
  } catch (err) {
    logger.warn(`[CryptoSync] Failed to read cached crypto dashboard: ${err.message}`);
  }
  return null;
}

export async function runCryptoSync({ syncFirebase = true } = {}) {
  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    const startMs = Date.now();
    logger.info('[CryptoSync] Computing live Crypto Dashboard & Top-60 Scanner...');

    try {
      const stdout = await new Promise((resolve, reject) => {
        let out = '';
        let errOut = '';

        let pyProcess = spawn(pythonEnv, [scriptPath], {
          env: { ...process.env, PYTHONUNBUFFERED: '1' },
        });

        pyProcess.on('error', (err) => {
          logger.warn(`[CryptoSync] venv python failed (${err.message}), falling back to python3`);
          pyProcess = spawn('python3', [scriptPath], {
            env: { ...process.env, PYTHONUNBUFFERED: '1' },
          });
          attachHandlers(pyProcess);
        });

        if (pyProcess.pid) {
          attachHandlers(pyProcess);
        }

        function attachHandlers(child) {
          child.stdout.on('data', (chunk) => {
            out += chunk.toString();
          });
          child.stderr.on('data', (chunk) => {
            errOut += chunk.toString();
          });
          child.on('close', (code) => {
            if (code !== 0) {
              reject(new Error(`crypto_scanner_job.py exited with code ${code}: ${errOut.slice(-400)}`));
            } else {
              resolve(out);
            }
          });
        }
      });

      const startMarker = '__CRYPTO_DASHBOARD_JSON_START__';
      const endMarker = '__CRYPTO_DASHBOARD_JSON_END__';
      const sIdx = stdout.indexOf(startMarker);
      const eIdx = stdout.indexOf(endMarker);

      if (sIdx === -1 || eIdx === -1 || eIdx <= sIdx) {
        throw new Error('Could not parse JSON markers from crypto_scanner_job.py output');
      }

      const jsonStr = stdout.slice(sIdx + startMarker.length, eIdx).trim();
      const payload = JSON.parse(jsonStr);

      memoryCache = payload;
      try {
        fs.mkdirSync(path.dirname(cacheFilePath), { recursive: true });
        fs.writeFileSync(cacheFilePath, JSON.stringify(payload, null, 2), 'utf8');
      } catch (fsErr) {
        logger.warn(`[CryptoSync] Could not write local cache file: ${fsErr.message}`);
      }

      if (syncFirebase) {
        try {
          let firestore = getDb();
          if (!firestore) {
            initFirebase();
            firestore = getDb();
          }
          if (firestore) {
            await firestore
              .collection('screener')
              .doc('crypto_dashboard')
              .set({
                ...payload,
                updated_at: new Date(),
              });
            logger.info(
              `[CryptoSync] Synced screener/crypto_dashboard to Firebase (${payload.regime?.overall_light?.toUpperCase()} — Score ${payload.regime?.composite_score} | 4H:${payload.counts?.momentum_4h ?? 0} Swing:${payload.counts?.swing_1d ?? 0} Cross:${payload.counts?.cross_radar ?? 0})`
            );
          }
        } catch (fbErr) {
          logger.error(`[CryptoSync] Firebase sync error: ${fbErr.message}`);
        }
      }

      const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(1);
      await dbLogger(
        'crypto-sync',
        'success',
        `Crypto Dashboard updated in ${elapsedSec}s — Light: ${payload.regime?.overall_light?.toUpperCase()} (${payload.regime?.composite_score}/100) | 4H:${payload.counts?.momentum_4h ?? 0} Swing:${payload.counts?.swing_1d ?? 0} Cross:${payload.counts?.cross_radar ?? 0}`
      );

      return payload;
    } catch (err) {
      logger.error(`[CryptoSync] Failed: ${err.message}`);
      await dbLogger('crypto-sync', 'error', `Crypto Sync failed: ${err.message}`);
      throw err;
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}
