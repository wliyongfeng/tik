/**
 * Binance source — free public endpoints, 1200 req/min, no API key.
 * Provides price + K-line data only (no market cap / supply / ATH).
 * Uses simple symbol guessing to avoid the heavy exchangeInfo endpoint.
 */
import { fetchJSON } from '../fetch.js';

const BASE = 'https://api.binance.com/api/v3';

export const name = 'Binance';

// Common quote currencies to try (in preference order)
const QUOTES = ['USDT', 'USDC', 'BUSD', 'USD'];

// Known symbols that differ from their usual ticker
const KNOWN = {
  'BTC': ['BTCUSDT', 'BTCUSDC', 'BTCUSD'],
  'ETH': ['ETHUSDT', 'ETHUSDC', 'ETHUSD'],
  // Everything else: try <SYMBOL>USDT, <SYMBOL>USDC, etc.
};

/**
 * Find a valid trading pair by trying common quote currencies.
 * Returns {symbol, base, quote} or null.
 */
async function findPair(query) {
  const base = query.toUpperCase();

  // Use known pairs if available
  const candidates = KNOWN[base] || QUOTES.map(q => `${base}${q}`);

  // Try each candidate — the first one that works, we use
  for (const pair of candidates) {
    try {
      const data = await fetchJSON(`${BASE}/ticker/price?symbol=${pair}`);
      if (data && data.price) {
        // Extract quote from pair
        const quote = pair.slice(base.length);
        return { symbol: pair, base, quote };
      }
    } catch (e) {
      // 400/404 = pair doesn't exist, try next
      const msg = e.message || '';
      if (msg.includes('400') || msg.includes('404') || msg.includes('Invalid symbol')) continue;
      throw e; // Real error — propagate
    }
  }
  return null;
}

// --------------- API ---------------

export async function lookup(query) {
  const pair = await findPair(query);
  if (!pair) return null;
  return { id: pair.symbol, symbol: pair.base, name: pair.symbol };
}

export async function getMarketData(pairSymbol) {
  const [ticker, day] = await Promise.all([
    fetchJSON(`${BASE}/ticker/price?symbol=${pairSymbol}`),
    fetchJSON(`${BASE}/ticker/24hr?symbol=${pairSymbol}`),
  ]);

  const price = parseFloat(ticker.price) || null;
  const high = parseFloat(day.highPrice) || null;
  const low = parseFloat(day.lowPrice) || null;
  const change = parseFloat(day.priceChange) || null;
  const changePct = parseFloat(day.priceChangePercent) || null;
  const volume = parseFloat(day.quoteVolume) || null;

  // Extract base: strip known quote suffixes
  const base = pairSymbol.replace(/(USDT|USDC|BUSD|USD|USDP|TUSD|FDUSD|TRY|EUR|GBP|AUD|BTC|ETH|BNB|DAI)$/, '');

  return {
    id: pairSymbol,
    symbol: base.toUpperCase(),
    name: base.toUpperCase(),
    image: null,
    market_data: {
      current_price: price,
      market_cap: null,
      fully_diluted_valuation: null,
      total_volume: volume,
      high_24h: high,
      low_24h: low,
      price_change_24h: change,
      price_change_percentage_24h: changePct,
      circulating_supply: null,
      total_supply: null,
      max_supply: null,
      ath: null,
      ath_change_percentage: null,
      ath_date: null,
    },
  };
}

export async function getChartData(pairSymbol, days = 90) {
  const limit = Math.min(days, 1000);
  const data = await fetchJSON(
    `${BASE}/klines?symbol=${pairSymbol}&interval=1d&limit=${limit}`
  );

  const prices = [];
  const timestamps = [];
  const volumes = [];
  for (const k of data || []) {
    timestamps.push(k[0]);
    prices.push(parseFloat(k[4]));   // close
    volumes.push(parseFloat(k[5]));  // base volume
  }

  return { prices, timestamps, volumes };
}

export async function getExchanges(_pairSymbol) {
  return [];
}

/**
 * Fetch Binance futures funding rate for a coin (USDT perpetual).
 * Tries common contract symbol variations.
 * Returns null if the coin doesn't have a USDT perpetual contract.
 */
export async function getFundingRate(query) {
  const base = query.toUpperCase();

  // Some coins use scaled contracts: 1000SHIB, 1000PEPE, etc.
  const candidates = [`${base}USDT`, `1000${base}USDT`];

  for (const symbol of candidates) {
    try {
      const data = await fetchJSON(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${symbol}`);
      if (data && data.lastFundingRate !== undefined) {
        return {
          symbol: base,
          mark_price: parseFloat(data.markPrice) || null,
          index_price: parseFloat(data.indexPrice) || null,
          funding_rate: parseFloat(data.lastFundingRate) || null,
          next_funding_time: data.nextFundingTime || null,
          contract_symbol: symbol,
        };
      }
    } catch (e) {
      const msg = e.message || '';
      // 400 = symbol doesn't exist, try next. Other errors = propagate
      if (!msg.includes('400') && !msg.includes('Invalid symbol')) throw e;
    }
  }

  return null;
}

/**
 * Fetch all USDT tickers and return top gainers + losers by 24h change %.
 */
export async function getTopMovers() {
  const data = await fetchJSON(`${BASE}/ticker/24hr`);

  // Filter USDT pairs, exclude stablecoins and low-volume tokens
  const exclude = new Set(['USDCUSDT', 'BUSDUSDT', 'DAIUSDT', 'TUSDUSDT', 'USDPUSDT', 'FDUSDUSDT',
    'USDCUSDC', 'BUSDUSDT', 'EURUSDT', 'GBPUSDT', 'BTCUSDT', 'ETHUSDT']);

  const tickers = (data || [])
    .filter(t => t.symbol.endsWith('USDT') && !exclude.has(t.symbol))
    .map(t => ({
      symbol: t.symbol.replace('USDT', ''),
      price: parseFloat(t.lastPrice) || 0,
      change_pct: parseFloat(t.priceChangePercent) || 0,
      volume: parseFloat(t.quoteVolume) || 0,
      high: parseFloat(t.highPrice) || 0,
      low: parseFloat(t.lowPrice) || 0,
    }))
    .filter(t => t.volume > 1000000 && t.price > 0); // min $1M volume

  // Sort by change % (desc = gainers, asc = losers)
  const sorted = [...tickers].sort((a, b) => b.change_pct - a.change_pct);

  return {
    gainers: sorted.slice(0, 10),
    losers: sorted.slice(-10).reverse(),  // worst 10, reversed (worst first)
  };
}
