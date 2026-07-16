/**
 * MEXC source — free public API, no key, generous rate limits.
 * Price + K-line data only (no market cap / supply / ATH).
 */
import { fetchJSON } from '../fetch.js';

const BASE = 'https://api.mexc.com/api/v3';

export const name = 'MEXC';

async function findPair(query) {
  const base = query.toUpperCase();
  const candidates = [`${base}USDT`, `${base}USDC`, `${base}USD`];

  for (const symbol of candidates) {
    try {
      const data = await fetchJSON(`${BASE}/ticker/price?symbol=${symbol}`);
      if (data && data.price) {
        return { symbol, base };
      }
    } catch (e) {
      const msg = e.message || '';
      if (msg.includes('400') || msg.includes('404') || msg.includes('Invalid')) continue;
      throw e;
    }
  }
  return null;
}

// --------------- API ---------------

export async function lookup(query) {
  const info = await findPair(query);
  if (!info) return null;
  return { id: info.symbol, symbol: info.base, name: info.base };
}

export async function getMarketData(pairSymbol) {
  const [ticker, day] = await Promise.all([
    fetchJSON(`${BASE}/ticker/price?symbol=${pairSymbol}`),
    fetchJSON(`${BASE}/ticker/24hr?symbol=${pairSymbol}`),
  ]);

  const price = parseFloat(ticker.price) || null;
  const high = parseFloat(day.highPrice) || null;
  const low = parseFloat(day.lowPrice) || null;
  const changePct = parseFloat(day.priceChangePercent) || null;
  const volume = parseFloat(day.quoteVolume) || null;
  const base = pairSymbol.replace(/(USDT|USDC|BUSD|USD|USDP|TUSD)$/, '');

  return {
    id: pairSymbol, symbol: base, name: base, image: null,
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

export async function getChartData(pairSymbol, days = 90) {
  const limit = Math.min(days, 1000);
  const data = await fetchJSON(
    `${BASE}/klines?symbol=${pairSymbol}&interval=1d&limit=${limit}`
  );

  const prices = [], timestamps = [], volumes = [];
  for (const k of data || []) {
    timestamps.push(k[0]);
    prices.push(parseFloat(k[4]));  // close
    volumes.push(parseFloat(k[5])); // volume
  }
  return { prices, timestamps, volumes };
}

export async function getExchanges(_id) {
  return [];
}
