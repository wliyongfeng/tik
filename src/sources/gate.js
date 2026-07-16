/**
 * Gate.io source — free public API, no key, ~200 req/min.
 * Price + K-line data only (no market cap / supply / ATH).
 */
import { fetchJSON } from '../fetch.js';

const BASE = 'https://api.gateio.ws/api/v4';

export const name = 'Gate';

/**
 * Find a trading pair by trying common quote currencies.
 */
async function findPair(query) {
  const base = query.toUpperCase();
  // Gate uses underscore format: BTC_USDT
  const candidates = [`${base}_USDT`, `${base}_USDC`, `${base}_USD`];

  for (const pair of candidates) {
    try {
      const data = await fetchJSON(`${BASE}/spot/tickers?currency_pair=${pair}`);
      if (data && data.length > 0 && data[0].last) {
        return { pair, base };
      }
    } catch (e) {
      const msg = e.message || '';
      if (msg.includes('400') || msg.includes('404') || msg.includes('INVALID_CURRENCY')) continue;
      throw e;
    }
  }
  return null;
}

// --------------- API ---------------

export async function lookup(query) {
  const info = await findPair(query);
  if (!info) return null;
  return { id: info.pair, symbol: info.base, name: info.base };
}

export async function getMarketData(pairId) {
  const data = await fetchJSON(`${BASE}/spot/tickers?currency_pair=${pairId}`);
  const t = (data && data[0]) || {};

  const price = parseFloat(t.last) || null;
  const high = parseFloat(t.high_24h) || null;
  const low = parseFloat(t.low_24h) || null;
  const changePct = parseFloat(t.change_percentage) || null;
  const volume = parseFloat(t.quote_volume) || null;
  const base = pairId.split('_')[0];

  return {
    id: pairId, symbol: base, name: base, image: null,
    market_data: {
      current_price: price,
      market_cap: null,
      fully_diluted_valuation: null,
      total_volume: volume,
      high_24h: high,
      low_24h: low,
      price_change_24h: null,
      price_change_percentage_24h: changePct,
      circulating_supply: null, total_supply: null, max_supply: null,
      ath: null, ath_change_percentage: null, ath_date: null,
    },
  };
}

export async function getChartData(pairId, days = 90) {
  const limit = Math.min(days, 1000);
  const data = await fetchJSON(
    `${BASE}/spot/candlesticks?currency_pair=${pairId}&interval=1d&limit=${limit}`
  );

  const prices = [], timestamps = [], volumes = [];
  for (const k of data || []) {
    timestamps.push(parseInt(k[0]) * 1000);
    prices.push(parseFloat(k[2]));  // close
    volumes.push(parseFloat(k[6])); // quote volume
  }
  return { prices, timestamps, volumes };
}

export async function getExchanges(_id) {
  return [];
}
