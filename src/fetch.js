/**
 * Tiny HTTP helper — respects proxy, never keeps connections alive.
 * Uses Node built-in http/https — zero dependencies.
 */
import https from 'node:https';
import http from 'node:http';

const UA = 'tik/1.0';
const TIMEOUT = 10_000; // 10s request timeout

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
  if (statusCode === 429) throw new Error('Rate limited. Wait and retry.');
  if (statusCode === 404) throw new Error('Not found.');
  if (statusCode === 403) throw new Error('Denied (403).');
  if (statusCode >= 400) throw new Error(`API error ${statusCode}: ${body.slice(0, 200)}`);
}

// Common options: no keepAlive, short timeout
function reqOpts(extra) {
  return { timeout: TIMEOUT, agent: false, ...extra };
}

/**
 * Minimal fetch-like GET, returns parsed JSON. No keepAlive.
 * @param {string} urlStr
 * @param {object} [opts] - optional { headers: {...} } merged into request
 */
export async function fetchJSON(urlStr, opts = {}) {
  const target = new URL(urlStr);
  const proxy = getProxy();
  const useTLS = target.protocol === 'https:';
  const headers = { 'Accept': 'application/json', 'User-Agent': UA, ...(opts.headers || {}) };

  // ---------- HTTPS through HTTP CONNECT tunnel ----------
  if (proxy && useTLS) {
    // Step 1: CONNECT tunnel
    const socket = await new Promise((resolve, reject) => {
      const req = http.request(reqOpts({
        hostname: proxy.hostname,
        port: proxy.port,
        method: 'CONNECT',
        path: `${target.hostname}:${target.port || 443}`,
        headers: { Host: `${target.hostname}:${target.port || 443}`, 'User-Agent': UA },
      }));
      req.on('connect', (_res, sock) => {
        sock.setTimeout(TIMEOUT, () => { sock.destroy(); reject(new Error('Tunnel timeout')); });
        resolve(sock);
      });
      req.on('error', (e) => reject(new Error(`Proxy error: ${e.message}`)));
      req.end();
    });

    // Step 2: TLS over tunnel
    const text = await new Promise((resolve, reject) => {
      const tlsReq = https.request(reqOpts({
        socket,
        host: target.hostname,
        servername: target.hostname,
        path: target.pathname + target.search,
        method: 'GET',
        headers: { ...headers, Host: target.hostname },
      }), async (tlsRes) => {
        const body = await readBody(tlsRes);
        try { checkStatus(tlsRes.statusCode, body); resolve(body); }
        catch (e) { reject(e); }
      });
      tlsReq.on('error', (e) => {
        socket.destroy();
        reject(new Error(`TLS error: ${e.message}`));
      });
      tlsReq.on('timeout', () => { tlsReq.destroy(); socket.destroy(); reject(new Error('Request timeout')); });
      tlsReq.end();
    });

    socket.destroy();
    return JSON.parse(text);
  }

  // ---------- Direct HTTPS ----------
  if (useTLS) {
    const text = await new Promise((resolve, reject) => {
      const req = https.request(urlStr, reqOpts({ headers }), async (res) => {
        const body = await readBody(res);
        try { checkStatus(res.statusCode, body); resolve(body); }
        catch (e) { reject(e); }
      });
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('Request timeout')); });
      req.end();
    });
    return JSON.parse(text);
  }

  // ---------- Plain HTTP ----------
  const text = await new Promise((resolve, reject) => {
    const req = http.request(urlStr, reqOpts({ headers }), async (res) => {
      const body = await readBody(res);
      try { checkStatus(res.statusCode, body); resolve(body); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Request timeout')); });
    req.end();
  });
  return JSON.parse(text);
}
