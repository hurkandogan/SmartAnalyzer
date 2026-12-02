import { logger } from '../utils/logger.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Fetch a single symbol's live intraday quote via Yahoo Finance v8 chart meta.
 * Free, fast, no IBKR market data subscription required.
 */
async function fetchSingleQuote(symbol) {
  const cleanSym = encodeURIComponent(String(symbol).trim().toUpperCase());
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${cleanSym}?range=1d&interval=5m`;
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const meta = json?.chart?.result?.[0]?.meta;
    if (!meta || !meta.regularMarketPrice) return null;

    const price = Number(meta.regularMarketPrice);
    const prevClose = Number(meta.chartPreviousClose || meta.previousClose || 0);
    const dayHigh = Number(meta.regularMarketDayHigh || price);
    const dayLow = Number(meta.regularMarketDayLow || price);
    const volume = Number(meta.regularMarketVolume || 0);
    const changePct = prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0;

    return {
      symbol: String(symbol).toUpperCase(),
      price,
      prevClose,
      dayHigh,
      dayLow,
      volume,
      changePct: Number(changePct.toFixed(2)),
      fetchedAt: Date.now(),
    };
  } catch (err) {
    logger.debug(`[LiveQuotes] Failed for ${symbol}: ${err.message}`);
    return null;
  }
}

/**
 * Fetch live quotes for an array of symbols in gentle concurrent chunks (8 at a time).
 * 15 symbols take ~0.5s; 130 symbols take ~4s without hitting rate limits.
 *
 * @param {string[]} symbols
 * @param {number} concurrency
 * @returns {Promise<Map<string, object>>}
 */
export async function fetchLiveQuotes(symbols, concurrency = 8) {
  const unique = [...new Set((symbols || []).map((s) => String(s || '').trim().toUpperCase()).filter(Boolean))];
  const map = new Map();
  if (unique.length === 0) return map;

  for (let i = 0; i < unique.length; i += concurrency) {
    const chunk = unique.slice(i, i + concurrency);
    const results = await Promise.all(chunk.map((sym) => fetchSingleQuote(sym)));
    for (const q of results) {
      if (q && q.symbol) map.set(q.symbol, q);
    }
    if (i + concurrency < unique.length) {
      await sleep(180);
    }
  }
  return map;
}
