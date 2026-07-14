/**
 * CoinCap source — free, no API key, 200 req/min.
 * https://docs.coincap.io/
 */
import { fetchJSON } from '../fetch.js';

const BASE = 'https://api.coincap.io/v2';

export const name = 'CoinCap';

export async function lookup(query) {
  const data = await fetchJSON(`${BASE}/assets?search=${encodeURIComponent(query)}&limit=10`);
  const assets = data.data || [];
  if (!assets.length) return null;

  const q = query.toLowerCase().trim();

  // Exact symbol match (API returns ranked by relevance)
  const exact = assets.find(a => a.symbol?.toLowerCase() === q);
  if (exact) return { id: exact.id, symbol: exact.symbol, name: exact.name };

  // Exact ID match
  const exactId = assets.find(a => a.id?.toLowerCase() === q);
  if (exactId) return { id: exactId.id, symbol: exactId.symbol, name: exactId.name };

  // First result
  const a = assets[0];
  return { id: a.id, symbol: a.symbol, name: a.name };
}

export async function getMarketData(assetId) {
  const data = await fetchJSON(`${BASE}/assets/${assetId}`);
  const a = data.data || {};
  const price = parseFloat(a.priceUsd) || null;
  const supply = parseFloat(a.supply) || null;
  const maxSupply = parseFloat(a.maxSupply) || null;
  const marketCap = parseFloat(a.marketCapUsd) || null;

  return {
    id: a.id,
    symbol: (a.symbol || '').toUpperCase(),
    name: a.name,
    image: null,
    market_data: {
      current_price: price,
      market_cap: marketCap,
      fully_diluted_valuation: maxSupply ? price * maxSupply : null,
      total_volume: parseFloat(a.volumeUsd24Hr) || null,
      high_24h: null,   // CoinCap doesn't provide 24h high/low
      low_24h: null,
      price_change_24h: null,
      price_change_percentage_24h: parseFloat(a.changePercent24Hr) || null,
      circulating_supply: supply,
      total_supply: supply,
      max_supply: maxSupply,
      ath: null,        // CoinCap doesn't provide ATH
      ath_change_percentage: null,
      ath_date: null,
    },
  };
}

export async function getChartData(assetId, days = 90) {
  // CoinCap history: interval=d1, start/end in ms
  const end = Date.now();
  const start = end - days * 86400000;

  // CoinCap caps at ~2000 points; use d1 for < 1yr
  const data = await fetchJSON(
    `${BASE}/assets/${assetId}/history?interval=d1&start=${start}&end=${end}`
  );

  const points = data.data || [];
  return {
    prices: points.map(p => parseFloat(p.priceUsd)),
    timestamps: points.map(p => p.time),
    volumes: [], // CoinCap free history doesn't include volume
  };
}

export async function getExchanges(assetId) {
  const data = await fetchJSON(`${BASE}/assets/${assetId}/markets?limit=50`);
  const markets = data.data || [];

  // Group by exchange
  const exchangeMap = {};
  for (const m of markets) {
    const exName = m.exchangeId || 'Unknown';
    if (!exchangeMap[exName]) {
      exchangeMap[exName] = {
        pairs: [],
        volume_24h: 0,
        trust: 'N/A',
      };
    }
    exchangeMap[exName].pairs.push(`${m.baseSymbol}/${m.quoteSymbol}`);
    exchangeMap[exName].volume_24h += parseFloat(m.volumeUsd24Hr) || 0;
  }

  return Object.entries(exchangeMap)
    .map(([name, info]) => ({ name, ...info }))
    .sort((a, b) => b.volume_24h - a.volume_24h)
    .slice(0, 20);
}
