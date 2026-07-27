/**
 * Multi-source orchestrator with automatic fallback & data enrichment.
 *
 * Source priority (by reliability + data completeness):
 *   1. Binance       — 1200 req/min, free, no key, best price + K-line
 *   2. CoinMarketCap — 10k credits/mo, needs API key, full fundamentals
 *   3. MEXC          — great small-coin coverage, solid rate limits
 *   4. Gate.io       — good alt-coin coverage
 *   5. CoinGecko     — ~30 req/min, free, no key, complete but rate-limited
 *   6. feixiaohao    — Chinese market data
 *   7. CoinCap       — 200 req/min, free, no key, good fallback
 *
 * Strategy:
 *   - Binance for price/chart first (best rate limits, most reliable)
 *   - CoinMarketCap for fundamentals (market cap, supply, ATH)
 *   - If both unavailable: MEXC/Gate for price, CoinGecko for fundamentals
 *   - Market data merges: Binance price + CMC/CoinGecko fundamentals
 */

import * as binance from './sources/binance.js';
import * as coinmarketcap from './sources/coinmarketcap.js';
import * as mexc from './sources/mexc.js';
import * as gate from './sources/gate.js';
import * as coingecko from './sources/coingecko.js';
import * as feixiaohao from './sources/feixiaohao.js';
import * as coincap from './sources/coincap.js';

// Binance first: most reliable price/chart data + best rate limits.
// CoinMarketCap: full fundamental data (requires CMC_API_KEY env var).
// MEXC / Gate: great small-coin coverage, solid rate limits.
// CoinGecko: full fundamental data (rate-limited but free, no key).
// feixiaohao: Chinese market data.
// CoinCap: good when not blocked.
const SOURCES = [binance, coinmarketcap, mexc, gate, coingecko, feixiaohao, coincap];
let lastSource = null;

export function getLastSource() {
  return lastSource;
}

const RETRY_ON = [
  '429', 'Rate limit', 'Too Many', 'fetch failed',
  'ETIMEDOUT', 'ECONNREFUSED', 'ENOTFOUND', 'socket',
  'Proxy error', 'TLS error', 'timeout', 'blocked',
  'disconnected',
];

function isRetryable(e) {
  const msg = e.message || '';
  return RETRY_ON.some(p => msg.includes(p));
}

/**
 * Try `fn(src)` across sources in order. Falls through on retryable errors.
 */
async function tryAll(fn, sources = SOURCES) {
  const errors = [];
  for (const src of sources) {
    try {
      const result = await fn(src);
      // Accept result if it's not null/undefined (empty array is OK)
      if (result !== null && result !== undefined) {
        lastSource = src.name;
        return result;
      }
    } catch (e) {
      if (isRetryable(e)) {
        errors.push(`${src.name}: ${e.message}`);
        continue;
      }
      throw e;
    }
  }
  // If we exhausted all sources but have errors, throw
  if (errors.length >= sources.length) {
    const msg = errors.length ? ` (${errors.join('; ')})` : '';
    throw new Error(`All sources exhausted${msg}`);
  }
  // No source returned a result — return null
  return null;
}

/**
 * Resolve coin on a specific source. Returns {id, symbol, name} or null.
 */
async function resolveOn(src, query) {
  try {
    return await src.lookup(query);
  } catch {
    return null;
  }
}

// --------------- Public API ---------------

export async function lookup(query) {
  return tryAll(async (src) => {
    const r = await src.lookup(query);
    return r || null;
  });
}

/**
 * Fetch market data with enrichment.
 * If the first successful source lacks market_cap/ATH (e.g. Binance),
 * also try CoinMarketCap then CoinGecko to fill in fundamental data.
 */
export async function getMarketData(query, symbol) {
  let primary = null;

  // Phase 1: get whatever we can from best available source
  for (const src of SOURCES) {
    try {
      const coin = await src.lookup(symbol || query);
      if (!coin) continue;
      const data = await src.getMarketData(coin.id);
      if (data) {
        primary = data;
        lastSource = src.name;
        break;
      }
    } catch (e) {
      if (isRetryable(e)) continue;
      throw e;
    }
  }

  if (!primary) throw new Error(`Failed to fetch market data for ${symbol}`);

  const m = primary.market_data;

  // Phase 2: if fundamental data is missing, try CoinMarketCap then CoinGecko
  const needsEnrichment = m.market_cap == null || m.ath == null || m.circulating_supply == null;

  if (needsEnrichment) {
    // Enrichment sources in priority order: CoinMarketCap → CoinGecko
    const enrichmentSources = [coinmarketcap, coingecko];
    for (const encSrc of enrichmentSources) {
      try {
        const encCoin = await encSrc.lookup(symbol || query);
        if (encCoin) {
          const encData = await encSrc.getMarketData(encCoin.id);
          if (encData) {
            const em = encData.market_data;
            if (m.market_cap == null && em.market_cap != null) m.market_cap = em.market_cap;
            if (m.fully_diluted_valuation == null && em.fully_diluted_valuation != null) m.fully_diluted_valuation = em.fully_diluted_valuation;
            if (m.circulating_supply == null && em.circulating_supply != null) m.circulating_supply = em.circulating_supply;
            if (m.total_supply == null && em.total_supply != null) m.total_supply = em.total_supply;
            if (m.max_supply == null && em.max_supply != null) m.max_supply = em.max_supply;
            if (m.ath == null && em.ath != null) m.ath = em.ath;
            if (m.ath_change_percentage == null && em.ath_change_percentage != null) m.ath_change_percentage = em.ath_change_percentage;
            if (m.ath_date == null && em.ath_date != null) m.ath_date = em.ath_date;
            if (m.total_volume == null && em.total_volume != null) m.total_volume = em.total_volume;
            lastSource = `${lastSource} + ${encSrc.name}`;

            // If all fields are now filled, stop
            if (m.market_cap != null && m.ath != null && m.circulating_supply != null) break;
          }
        }
      } catch {
        // Enrichment from this source failed — try next
      }
    }
  }

  return primary;
}

/**
 * Fetch chart data.
 * Prioritizes Binance for K-line data (best rate limits, most reliable).
 */
export async function getChartData(query, symbol, days = 90) {
  try {
    const result = await tryAll(async (src) => {
      const coin = await resolveOn(src, symbol || query);
      if (!coin) return null;
      const data = await src.getChartData(coin.id, days);
      if (!data.prices || !data.prices.length) return null;
      return data;
    });
    return result || { prices: [], timestamps: [], volumes: [] };
  } catch {
    return { prices: [], timestamps: [], volumes: [] };
  }
}

/**
 * Fetch Binance futures funding rate (optional — returns null if unavailable).
 */
export async function getFundingRate(query) {
  try {
    return await tryAll(async (src) => {
      if (!src.getFundingRate) return null;
      return src.getFundingRate(query);
    });
  } catch {
    return null;
  }
}

/**
 * Fetch 24h top gainers & losers.
 * Priority: CoinMarketCap → CoinGecko → Binance.
 */
export async function getTopMovers() {
  return tryAll(async (src) => {
    if (!src.getTopMovers) return null;
    const data = await src.getTopMovers();
    if (!data || (!data.gainers.length && !data.losers.length)) return null;
    return data;
  }, [coinmarketcap, coingecko, binance]);
}

/**
 * Fetch exchange listings.
 */
export async function getExchanges(query, symbol) {
  try {
    const result = await tryAll(async (src) => {
      const coin = await resolveOn(src, symbol || query);
      if (!coin) return null;
      const data = await src.getExchanges(coin.id);
      if (!data || !data.length) return null;
      return data;
    });
    return result || [];
  } catch {
    return [];
  }
}
