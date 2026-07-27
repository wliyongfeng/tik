/**
 * CoinMarketCap source — free tier (10k credits/month), requires API key.
 * https://coinmarketcap.com/api/
 *
 * Set CMC_API_KEY or COINMARKETCAP_API_KEY environment variable.
 *
 * Cost per call:
 *   /v1/cryptocurrency/map              — 1 credit
 *   /v2/cryptocurrency/quotes/latest    — 1 credit per 100 symbols
 *   /v1/cryptocurrency/listings/latest  — 1 credit per 100 coins
 *   /v2/cryptocurrency/info             — 1 credit per 100 coins
 *
 * Free tier: 10,000 credits / month.
 */
import { fetchJSON } from '../fetch.js';

const BASE = 'https://pro-api.coinmarketcap.com';

export const name = 'CoinMarketCap';

function getApiKey() {
  return process.env.CMC_API_KEY || process.env.COINMARKETCAP_API_KEY || null;
}

function authHeaders() {
  const key = getApiKey();
  if (!key) return null;
  return { 'X-CMC_PRO_API_KEY': key };
}

// --------------- Public API ---------------

export async function lookup(query) {
  const h = authHeaders();
  if (!h) return null;

  const q = query.toUpperCase().trim();

  try {
    // Try direct symbol lookup first
    const data = await fetchJSON(
      `${BASE}/v1/cryptocurrency/quotes/latest?symbol=${encodeURIComponent(q)}&convert=USD`,
      { headers: h }
    );
    const ids = Object.keys(data.data || {});
    if (ids.length) {
      const coin = data.data[ids[0]];
      return { id: String(coin.id), symbol: coin.symbol, name: coin.name };
    }
  } catch (e) {
    const msg = e.message || '';
    if (msg.includes('400') || msg.includes('404')) {
      // Fall through to map endpoint for fuzzy search
    } else {
      throw e;
    }
  }

  // Fallback: search via map endpoint
  try {
    const data = await fetchJSON(
      `${BASE}/v1/cryptocurrency/map?symbol=${encodeURIComponent(q)}`,
      { headers: h }
    );
    const coins = data.data || [];
    if (!coins.length) return null;

    const exact = coins.find(c => c.symbol?.toUpperCase() === q);
    if (exact) return { id: String(exact.id), symbol: exact.symbol, name: exact.name };

    return { id: String(coins[0].id), symbol: coins[0].symbol, name: coins[0].name };
  } catch {
    return null;
  }
}

export async function getMarketData(coinId) {
  const h = authHeaders();
  if (!h) return null;

  const data = await fetchJSON(
    `${BASE}/v2/cryptocurrency/quotes/latest?id=${encodeURIComponent(coinId)}&convert=USD`,
    { headers: h }
  );

  const coin = data.data?.[String(coinId)];
  if (!coin) return null;

  const q = coin.quote?.USD || {};
  const pct = q.percent_change_24h || 0;

  // Reverse-calculate absolute change from percentage:
  //   percent = (new - old) / old * 100  →  old = new / (1 + percent/100)
  //   absolute_change = new - old
  const price_change_24h = pct !== 0 && q.price != null
    ? q.price - q.price / (1 + pct / 100)
    : null;

  return {
    id: String(coin.id),
    symbol: (coin.symbol || '').toUpperCase(),
    name: coin.name,
    image: null,
    market_data: {
      current_price: q.price || null,
      market_cap: q.market_cap || null,
      fully_diluted_valuation: q.fully_diluted_market_cap || null,
      total_volume: q.volume_24h || null,
      high_24h: null, // CMC free tier doesn't provide 24h high/low
      low_24h: null,
      price_change_24h: price_change_24h,
      price_change_percentage_24h: q.percent_change_24h || null,
      circulating_supply: coin.circulating_supply || null,
      total_supply: coin.total_supply || null,
      max_supply: coin.max_supply || null,
      ath: null, // CMC free tier doesn't provide ATH
      ath_change_percentage: null,
      ath_date: null,
    },
  };
}

export async function getChartData(_coinId, _days) {
  // CMC free tier doesn't include historical OHLCV.
  // Return null so the orchestrator falls through to the next source.
  return null;
}

export async function getExchanges(_coinId) {
  // CMC market-pairs endpoint is not available on free tier.
  return [];
}

/**
 * Fetch top gainers & losers from CMC listings.
 */
export async function getTopMovers() {
  const h = authHeaders();
  if (!h) return null;

  try {
    // Get top 100 by 24h change to find gainers + losers
    const [gainersData, losersData] = await Promise.all([
      fetchJSON(
        `${BASE}/v1/cryptocurrency/listings/latest?start=1&limit=100&sort=percent_change_24h&sort_dir=desc&convert=USD`,
        { headers: h }
      ),
      fetchJSON(
        `${BASE}/v1/cryptocurrency/listings/latest?start=1&limit=100&sort=percent_change_24h&sort_dir=asc&convert=USD`,
        { headers: h }
      ),
    ]);

    const mapCoin = (c) => ({
      symbol: (c.symbol || '').toUpperCase(),
      price: c.quote?.USD?.price || 0,
      change_pct: c.quote?.USD?.percent_change_24h || 0,
      volume: c.quote?.USD?.volume_24h || 0,
      market_cap: c.quote?.USD?.market_cap || 0,
      fdv: c.quote?.USD?.fully_diluted_market_cap || null,
    });

    const gainers = (gainersData.data || []).map(mapCoin).filter(c => c.volume > 500000);
    const losers = (losersData.data || []).map(mapCoin).filter(c => c.volume > 500000);

    return {
      gainers: gainers.slice(0, 10),
      losers: losers.slice(0, 10),
    };
  } catch {
    return null;
  }
}
