/**
 * CoinGecko source — free tier, ~10-30 req/min, most complete data.
 * Used as fallback when other sources are exhausted.
 */
import { fetchJSON } from '../fetch.js';

const BASE = 'https://api.coingecko.com/api/v3';

export const name = 'CoinGecko';

export async function lookup(query) {
  const data = await fetchJSON(`${BASE}/search?query=${encodeURIComponent(query)}`);
  const coins = data.coins || [];
  if (!coins.length) return null;

  const q = query.toLowerCase().trim();
  const exact = coins.find(c => c.symbol?.toLowerCase() === q);
  if (exact) return { id: exact.id, symbol: exact.symbol, name: exact.name };
  const exactId = coins.find(c => c.id?.toLowerCase() === q);
  if (exactId) return { id: exactId.id, symbol: exactId.symbol, name: exactId.name };
  return { id: coins[0].id, symbol: coins[0].symbol, name: coins[0].name };
}

export async function getMarketData(coinId) {
  const data = await fetchJSON(
    `${BASE}/coins/${coinId}?localization=false&tickers=false&community_data=false&developer_data=false&sparkline=false`
  );
  return {
    id: data.id,
    symbol: data.symbol?.toUpperCase(),
    name: data.name,
    image: data.image?.small,
    market_data: {
      current_price: data.market_data?.current_price?.usd,
      market_cap: data.market_data?.market_cap?.usd,
      fully_diluted_valuation: data.market_data?.fully_diluted_valuation?.usd,
      total_volume: data.market_data?.total_volume?.usd,
      high_24h: data.market_data?.high_24h?.usd,
      low_24h: data.market_data?.low_24h?.usd,
      price_change_24h: data.market_data?.price_change_24h,
      price_change_percentage_24h: data.market_data?.price_change_percentage_24h,
      circulating_supply: data.market_data?.circulating_supply,
      total_supply: data.market_data?.total_supply,
      max_supply: data.market_data?.max_supply,
      ath: data.market_data?.ath?.usd,
      ath_change_percentage: data.market_data?.ath_change_percentage?.usd,
      ath_date: data.market_data?.ath_date?.usd,
    },
  };
}

export async function getChartData(coinId, days = 90) {
  const data = await fetchJSON(
    `${BASE}/coins/${coinId}/market_chart?vs_currency=usd&days=${days}`
  );
  return {
    prices: data.prices?.map(p => p[1]) || [],
    timestamps: data.prices?.map(p => p[0]) || [],
    volumes: data.total_volumes?.map(v => v[1]) || [],
  };
}

export async function getExchanges(coinId) {
  const data = await fetchJSON(`${BASE}/coins/${coinId}/tickers`);
  const exchanges = {};
  for (const t of data.tickers || []) {
    const exName = t.market?.name || 'Unknown';
    if (!exchanges[exName]) {
      exchanges[exName] = { pairs: [], volume_24h: 0, trust: t.trust_score || 'N/A' };
    }
    exchanges[exName].pairs.push(`${t.base}/${t.target}`);
    exchanges[exName].volume_24h += t.volume || 0;
  }
  return Object.entries(exchanges)
    .map(([name, info]) => ({ name, ...info }))
    .sort((a, b) => b.volume_24h - a.volume_24h)
    .slice(0, 20);
}
