/**
 * Tiny HTTP helper that respects proxy settings (both upper/lowercase env vars).
 * Uses Node built-in http/https — zero dependencies.
 */
import https from 'node:https';
import http from 'node:http';

const UA = 'tik/1.0';

/**
 * Return {hostname, port} for the proxy, or null if none configured.
 */
function getProxy() {
  const raw = process.env.https_proxy || process.env.HTTPS_PROXY
           || process.env.http_proxy  || process.env.HTTP_PROXY
           || process.env.all_proxy   || process.env.ALL_PROXY;
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return { hostname: u.hostname, port: u.port || 3128 };
  } catch {
    return null;
  }
}

function readBody(res) {
  return new Promise((resolve) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
  });
}

function checkStatus(statusCode, body) {
  if (statusCode === 429) throw new Error(`Rate limited by CoinGecko. Wait a minute and retry.`);
  if (statusCode === 404) throw new Error(`Coin not found.`);
  if (statusCode === 403) throw new Error(`CoinGecko denied request (403). Try again later.\n    ${body.slice(0, 200)}`);
  if (statusCode >= 400) throw new Error(`API error ${statusCode}: ${body.slice(0, 200)}`);
}

/**
 * Minimal fetch-like GET that returns parsed JSON.
 * Routes through proxy when configured, via HTTP CONNECT tunneling.
 */
export async function fetchJSON(urlStr) {
  const target = new URL(urlStr);
  const proxy = getProxy();
  const useTLS = target.protocol === 'https:';
  const headers = {
    'Accept': 'application/json',
    'User-Agent': UA,
  };

  // ---------- HTTPS through HTTP CONNECT tunnel ----------
  if (proxy && useTLS) {
    const socket = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: proxy.hostname,
        port: proxy.port,
        method: 'CONNECT',
        path: `${target.hostname}:${target.port || 443}`,
        headers: { Host: `${target.hostname}:${target.port || 443}`, 'User-Agent': UA },
      });
      req.on('connect', (_res, sock) => resolve(sock));
      req.on('error', (e) => reject(new Error(`Proxy error: ${e.message}`)));
      req.end();
    });

    const text = await new Promise((resolve, reject) => {
      const tlsReq = https.request({
        socket,
        host: target.hostname,
        servername: target.hostname,
        path: target.pathname + target.search,
        method: 'GET',
        headers: { ...headers, Host: target.hostname },
      }, async (tlsRes) => {
        const body = await readBody(tlsRes);
        try {
          checkStatus(tlsRes.statusCode, body);
          resolve(body);
        } catch (e) { reject(e); }
      });
      tlsReq.on('error', (e) => reject(new Error(`TLS error: ${e.message}`)));
      tlsReq.end();
    });

    return JSON.parse(text);
  }

  // ---------- Direct HTTPS (no proxy) ----------
  if (useTLS) {
    const text = await new Promise((resolve, reject) => {
      const req = https.request(urlStr, { headers }, async (res) => {
        const body = await readBody(res);
        try {
          checkStatus(res.statusCode, body);
          resolve(body);
        } catch (e) { reject(e); }
      });
      req.on('error', reject);
      req.end();
    });
    return JSON.parse(text);
  }

  // ---------- Plain HTTP ----------
  const text = await new Promise((resolve, reject) => {
    const req = http.request(urlStr, { headers }, async (res) => {
      const body = await readBody(res);
      try {
        checkStatus(res.statusCode, body);
        resolve(body);
      } catch (e) { reject(e); }
    });
    req.on('error', reject);
    req.end();
  });
  return JSON.parse(text);
}
