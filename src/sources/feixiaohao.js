/**
 * feixiaohao (非小号) source — Chinese crypto data aggregator.
 *
 * Data is extracted from Nuxt SSR HTML (window.__NUXT__).
 * Values are in CNY — converted to USD via a fixed rate (~7.25).
 *
 * Provides: price, market cap, volume, 24h high/low, supply (incomplete).
 * Missing: ATH, exchanges (would require additional page fetches).
 */
import https from 'node:https';
import http from 'node:http';

export const name = 'feixiaohao';

const BASE = 'https://www.feixiaohao.com';
const CNY_USD = 7.25; // approximate — CoinGecko/Binance are preferred for USD

// --------------- HTTP (HTML) ---------------

function getProxy() {
  const raw = process.env.https_proxy || process.env.HTTPS_PROXY
           || process.env.http_proxy  || process.env.HTTP_PROXY
           || process.env.all_proxy   || process.env.ALL_PROXY;
  if (!raw) return null;
  try { const u = new URL(raw); return { hostname: u.hostname, port: u.port || 3128 }; } catch { return null; }
}

function fetchHTML(urlStr) {
  const target = new URL(urlStr);
  const proxy = getProxy();

  return new Promise((resolve, reject) => {
    const doReq = (sock) => {
      const tlsOpts = sock
        ? { socket: sock, host: target.hostname, servername: target.hostname, path: target.pathname + target.search, method: 'GET', headers: { Host: target.hostname, 'User-Agent': 'tik/1.0', Accept: 'text/html' } }
        : urlStr;
      const req = (sock
        ? https.request(tlsOpts, (res) => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
          })
        : https.request(urlStr, { headers: { 'User-Agent': 'tik/1.0', Accept: 'text/html' } }, (res) => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
          }));
      req.on('error', reject);
      req.end();
    };

    if (proxy) {
      http.request({
        hostname: proxy.hostname, port: proxy.port, method: 'CONNECT',
        path: `${target.hostname}:443`,
        headers: { Host: `${target.hostname}:443`, 'User-Agent': 'tik/1.0' },
      }).on('connect', (_res, s) => doReq(s))
        .on('error', reject)
        .end();
    } else {
      doReq(null);
    }
  });
}

// --------------- parsing ---------------

function cnyToUsd(cny) {
  if (cny == null || isNaN(cny)) return null;
  return cny / CNY_USD;
}

/**
 * Extract coin data from Nuxt SSR HTML.
 */
function parseNuxtData(html) {
  const m = html.match(/window\.__NUXT__=([^;]+)/);
  if (!m) return null;

  const fnStr = m[1];

  // Extract inlined values from the data object using regex
  const extract = (key) => {
    const re = new RegExp(key + ':(\\d+(?:\\.\\d+)?)');
    const match = fnStr.match(re);
    return match ? parseFloat(match[1]) : null;
  };

  const extractStr = (key) => {
    const re = new RegExp(key + ':"([^"]*)"');
    const match = fnStr.match(re);
    return match ? match[1] : null;
  };

  // Also check for variable references like "price:n" where n is an arg
  const hasVarRef = (key) => {
    const re = new RegExp(key + ':(?![0-9"\\[{tfn])');
    return fnStr.match(re) !== null;
  };

  const name = extractStr('name');
  const nameZh = hasVarRef('name_zh') ? null : extractStr('name_zh');
  const priceCny = extract('price_cny');
  const high = extract('high');
  const low = extract('low');
  const vol = extract('vol');
  const marketcap = extract('marketcap');
  const rank = extract('rank');
  const supply = extract('supply');
  const maxsupply = extract('maxsupply');

  // If price is a variable reference, use price_cny / rate
  const priceUsd = priceCny ? cnyToUsd(priceCny) : null;

  return {
    name: name || nameZh || '',
    price_cny: priceCny,
    price_usd: priceUsd,
    high_cny: high,
    low_cny: low,
    vol_cny: vol,
    marketcap_cny: marketcap,
    rank,
    supply,
    maxsupply,
  };
}

// --------------- slug mapping ---------------

// Common coin name → feixiaohao URL slug
const SLUG_MAP = {
  'BTC': 'bitcoin',
  'ETH': 'ethereum',
  'USDT': 'tether',
  'BNB': 'binance-coin',
  'SOL': 'solana',
  'XRP': 'ripple',
  'USDC': 'usd-coin',
  'ADA': 'cardano',
  'DOGE': 'dogecoin',
  'AVAX': 'avalanche',
  'DOT': 'polkadot-new',
  'MATIC': 'polygon',
  'SHIB': 'shiba-inu',
  'TRX': 'tron',
  'LINK': 'chainlink',
  'UNI': 'uniswap',
  'ATOM': 'cosmos',
  'LTC': 'litecoin',
  'FIL': 'filecoin',
  'APT': 'aptos',
  'ARB': 'arbitrum',
  'OP': 'optimism',
  'SUI': 'sui',
  'NEAR': 'near',
  'PEPE': 'pepe',
};

// --------------- API ---------------

export async function lookup(query) {
  const q = query.toUpperCase().trim();
  const slug = SLUG_MAP[q] || q.toLowerCase();

  try {
    const html = await fetchHTML(`${BASE}/currencies/${slug}/`);
    const data = parseNuxtData(html);
    if (data && data.name) {
      return {
        id: slug,
        symbol: q,
        name: data.name,
        _raw: data,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function getMarketData(slug) {
  const html = await fetchHTML(`${BASE}/currencies/${slug}/`);
  const d = parseNuxtData(html);
  if (!d) throw new Error('Failed to parse feixiaohao data');

  const price = d.price_usd;
  const marketCap = cnyToUsd(d.marketcap_cny);
  const volume = cnyToUsd(d.vol_cny);
  const high = cnyToUsd(d.high_cny);
  const low = cnyToUsd(d.low_cny);

  // Estimate FDV: price * maxsupply if both available
  let fdv = null;
  if (price && d.maxsupply) fdv = price * d.maxsupply;

  return {
    id: slug,
    symbol: '',
    name: d.name,
    image: null,
    market_data: {
      current_price: price,
      market_cap: marketCap,
      fully_diluted_valuation: fdv,
      total_volume: volume,
      high_24h: high,
      low_24h: low,
      price_change_24h: null,    // variable ref — hard to extract
      price_change_percentage_24h: null,
      circulating_supply: d.supply,
      total_supply: d.supply,
      max_supply: d.maxsupply,
      ath: null,                 // requires scraping history page
      ath_change_percentage: null,
      ath_date: null,
    },
  };
}

export async function getChartData(_slug, _days) {
  // feixiaohao chart data requires parsing their chart JS — skip for now
  return { prices: [], timestamps: [], volumes: [] };
}

export async function getExchanges(_slug) {
  // Exchange data requires scraping another page — skip
  return [];
}
