/**
 * Multi-source orchestrator with automatic fallback & data enrichment.
 *
 * Source priority (by reliability + rate limits):
 *   1. CoinCap   — 200 req/min, free, no key, most complete
 *   2. Binance   — 1200 req/min, free, no key, price + K-line only
 *   3. CoinGecko — ~30 req/min, free, no key, complete but rate-limited
 *
 * Strategy:
 *   - Try CoinCap for everything first
 *   - If CoinCap unreachable: Binance for price/chart, CoinGecko for cap/ATH/exchanges
 *   - Market data merges results: Binance price + CoinGecko fundamentals
 */

import * as coincap from './sources/coincap.js';
import * as binance from './sources/binance.js';
import * as mexc from './sources/mexc.js';
import * as gate from './sources/gate.js';
import * as coingecko from './sources/coingecko.js';
import * as feixiaohao from './sources/feixiaohao.js';

// Binance first: most reliable + best rate limits for price/chart.
// MEXC / Gate: great small-coin coverage, solid rate limits.
// CoinGecko: full fundamental data.
// feixiaohao: Chinese market data.
// CoinCap: good when not blocked.
const SOURCES = [binance, mexc, gate, coingecko, feixiaohao, coincap];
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
 * also try CoinGecko to fill in fundamental data.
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

  // Phase 2: if fundamental data is missing, try CoinGecko for enrichment
  const needsEnrichment = m.market_cap == null || m.ath == null || m.circulating_supply == null;

  if (needsEnrichment) {
    try {
      const cgCoin = await coingecko.lookup(symbol || query);
      if (cgCoin) {
        const cgData = await coingecko.getMarketData(cgCoin.id);
        if (cgData) {
          const cm = cgData.market_data;
          // Merge: keep Binance price/24h stats, take CoinGecko fundamentals
          if (m.market_cap == null) m.market_cap = cm.market_cap;
          if (m.fully_diluted_valuation == null) m.fully_diluted_valuation = cm.fully_diluted_valuation;
          if (m.circulating_supply == null) m.circulating_supply = cm.circulating_supply;
          if (m.total_supply == null) m.total_supply = cm.total_supply;
          if (m.max_supply == null) m.max_supply = cm.max_supply;
          if (m.ath == null) m.ath = cm.ath;
          if (m.ath_change_percentage == null) m.ath_change_percentage = cm.ath_change_percentage;
          if (m.ath_date == null) m.ath_date = cm.ath_date;
          if (m.total_volume == null) m.total_volume = cm.total_volume;
          lastSource = `${lastSource} + CoinGecko`;
        }
      }
    } catch {
      // Enrichment failed — partial data is better than nothing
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
 * Prefers CoinGecko (has market-cap filtering), falls back to Binance.
 */
export async function getTopMovers() {
  return tryAll(async (src) => {
    if (!src.getTopMovers) return null;
    const data = await src.getTopMovers();
    if (!data || (!data.gainers.length && !data.losers.length)) return null;
    return data;
  }, [coingecko, binance]);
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
