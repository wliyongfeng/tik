/**
 * Display formatting — market stats, exchanges table.
 */
import chalk from 'chalk';

// --------------- formatters ---------------

function usd(n) {
  if (n == null) return chalk.dim('N/A');
  return chalk.cyan(usdPlain(n));
}

/** Like usd() but pads to width before coloring (for aligned table columns). */
function usdPad(n, width) {
  return chalk.cyan(usdPlain(n).padStart(width));
}

function usdPlain(n) {
  if (n == null || isNaN(n)) return 'N/A';
  if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1) return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (n >= 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(8)}`;
}

function pct(n, decimals = 2) {
  if (n == null) return chalk.dim('N/A');
  const s = `${n >= 0 ? '+' : ''}${n.toFixed(decimals)}%`;
  return n >= 0 ? chalk.green(s) : chalk.red(s);
}

function num(n, decimals = 0) {
  if (n == null) return chalk.dim('N/A');
  if (n >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  return n.toLocaleString('en-US', { maximumFractionDigits: decimals });
}

// --------------- market info panel ---------------

const W = 78; // panel width
const CW = 36; // column width for left/right pairs

function row(label, value, label2, value2) {
  const left = `${chalk.dim(label.padEnd(14))} ${chalk.white(value.padEnd(18))}`;
  if (label2) {
    const right = `${chalk.dim(label2.padEnd(14))} ${chalk.white(value2)}`;
    return `  ${left}  ${right}\n`;
  }
  return `  ${left}\n`;
}

export function displayMarketInfo(coin) {
  const m = coin.market_data;
  const color = (m.price_change_percentage_24h ?? 0) >= 0 ? chalk.green : chalk.red;
  const arrow = (m.price_change_percentage_24h ?? 0) >= 0 ? '▲' : '▼';

  let out = '\n';

  // Header: name + price + 24h change
  const priceLine = `${color(usdPlain(m.current_price).padStart(12))}  ${color(`${arrow} ${pct(m.price_change_percentage_24h)}`)}`;
  out += `  ${chalk.bold.white(coin.name)}  ${chalk.dim(`(${coin.symbol})`)}`.padEnd(45) + priceLine + '\n';

  // 24h Range
  const range = `${usdPlain(m.low_24h)} — ${usdPlain(m.high_24h)}`;
  out += `  ${chalk.dim('─'.repeat(W))}\n`;
  out += row('24h Range', range, '24h Volume', usdPlain(m.total_volume));

  // FDV / Market Cap
  out += row('FDV', usdPlain(m.fully_diluted_valuation), 'Market Cap', usdPlain(m.market_cap));

  // Supply — Total before Circulating
  const totSup = m.total_supply != null ? `${num(m.total_supply)} ${coin.symbol}` : 'N/A';
  const circSup = m.circulating_supply != null ? `${num(m.circulating_supply)} ${coin.symbol}` : 'N/A';
  const maxSup = m.max_supply != null ? `${num(m.max_supply)} ${coin.symbol}` : '∞';
  out += row('Total Supply', totSup, 'Circ Supply', circSup);
  out += row('Max Supply', maxSup);

  // ATH
  const ath = usdPlain(m.ath);
  const athDate = m.ath_date
    ? new Date(m.ath_date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
    : 'N/A';
  const fromAth = pct(m.ath_change_percentage);
  out += row('ATH', ath, 'ATH Date', `${athDate}  ${chalk.dim(`(${fromAth})`)}`);

  return out;
}

// --------------- funding rate ---------------

export function displayFundingRate(fr) {
  if (!fr) return '';

  const rate = fr.funding_rate;
  const hours = fr.next_funding_time
    ? Math.max(0, Math.round((fr.next_funding_time - Date.now()) / 3600000 * 10) / 10)
    : null;

  const ratePct = rate != null ? `${(rate * 100).toFixed(4)}%` : 'N/A';
  const rateColor = rate != null && rate > 0 ? chalk.green : rate != null && rate < 0 ? chalk.red : chalk.dim;
  const direction = rate != null && rate > 0 ? '▲ Longs pay' : rate != null && rate < 0 ? '▼ Shorts pay' : '';

  const next = hours != null
    ? `${hours}h (${new Date(fr.next_funding_time).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })})`
    : '';

  let out = '';
  out += '\n';
  out += `  ${chalk.bold.yellow('Perps')} ${chalk.dim('│')} Funding ${rateColor(ratePct)} ${chalk.dim(direction)} ${chalk.dim('│')} Mark ${usd(fr.mark_price)} ${chalk.dim('│')} Next ${next}\n`;

  return out;
}

// --------------- exchange reputation ---------------

// Reputation score (0-100) based on brand recognition, trust, longevity
const REPUTATION = {
  'Binance': 100,
  'Binance US': 85,
  'Coinbase Exchange': 95,
  'Coinbase Pro': 95,
  'OKX': 88,
  'OKEx': 85,
  'Kraken': 90,
  'Bybit': 82,
  'KuCoin': 78,
  'Gate': 76,
  'Gate.io': 76,
  'Bitget': 75,
  'Bitfinex': 80,
  'Gemini': 85,
  'Crypto.com Exchange': 78,
  'Huobi': 72,
  'HTX': 72,
  'Upbit': 82,
  'Bithumb': 78,
  'MEXC': 65,
  'WhiteBIT': 60,
  'BitMart': 58,
  'Phemex': 55,
  'Poloniex': 60,
  'DigiFinex': 50,
  'XT.COM': 48,
  'Biconomy.com': 45,
  'LBank': 52,
  'Deepcoin': 42,
  'Tapbit': 42,
  'BingX': 50,
  'Deribit': 70,
  'Bullish': 60,
  'P2B': 40,
};

function repScore(name) {
  // Exact match first
  if (REPUTATION[name] != null) return REPUTATION[name];
  // Substring match (e.g. "Binance (Futures)" matches "Binance")
  for (const [key, score] of Object.entries(REPUTATION)) {
    if (name.includes(key)) return score;
  }
  return 25; // unknown exchange — base score
}

// --------------- exchanges table ---------------

export function displayExchanges(exchanges) {
  if (!exchanges || !exchanges.length) return chalk.dim('\n  No exchange data available.\n');

  // Rank by volume + reputation
  const maxVol = Math.max(...exchanges.map(e => e.volume_24h), 1);

  const ranked = exchanges
    .map(e => {
      const volNorm = Math.log10(e.volume_24h + 1) / Math.log10(maxVol + 1); // 0-1
      const repNorm = repScore(e.name) / 100; // 0-1
      const score = volNorm * 0.5 + repNorm * 0.5;
      return { ...e, _score: score };
    })
    .sort((a, b) => b._score - a._score);

  const top = ranked.slice(0, 3);

  let out = '';
  out += `\n  ${chalk.bold.white('Exchanges')} (top ${top.length} by volume & reputation)\n`;
  out += `  ${chalk.dim('─'.repeat(78))}\n`;

  for (let i = 0; i < top.length; i++) {
    const ex = top[i];
    const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉';
    const name = chalk.white(ex.name.padEnd(25));
    const vol = usd(ex.volume_24h).padStart(14);
    const pairs = chalk.dim(ex.pairs.slice(0, 3).join(', ') + (ex.pairs.length > 3 ? ` +${ex.pairs.length - 3} more` : ''));
    out += `  ${medal} ${name} ${vol}\n`;
    out += `     ${pairs}\n`;
  }

  return out;
}

// --------------- top movers ---------------

export function displayTopMovers(movers) {
  if (!movers || (!movers.gainers.length && !movers.losers.length)) {
    return chalk.dim('\n  No top movers data available.\n');
  }

  const hasMarketCap = movers.gainers[0]?.market_cap != null;
  const hasFdv = hasMarketCap && movers.gainers.some(c => c.fdv != null);

  // Column widths — Price gets extra space for long decimals
  const PW = 14; // Price (wider: $0.00000680, $1,234.56)
  const CW = 12; // 24h Change
  const FW = 14; // FDV / Market Cap / Volume
  const WW = hasFdv ? 100 : 84;

  let out = '';
  out += `\n  ${chalk.bold.white('24h Top Movers')}  ${chalk.dim('(market cap > $5M, 24h vol > $500K)')}\n`;

  const hdr = hasFdv
    ? `  ${chalk.dim('#  Symbol          Price          24h Change        FDV          Market Cap      Volume')}`
    : `  ${chalk.dim('#  Symbol          Price          24h Change        Market Cap      Volume')}`;

  // Gainers
  out += `\n  ${chalk.green.bold('▲  Top Gainers')}\n`;
  out += `  ${chalk.dim('─'.repeat(WW))}\n`;
  out += hdr + '\n';
  out += `  ${chalk.dim('─'.repeat(WW))}\n`;

  for (let i = 0; i < movers.gainers.length; i++) {
    const c = movers.gainers[i];
    const rank = String(i + 1).padStart(2);
    const sym = chalk.white(c.symbol.slice(0, 14).padEnd(14));
    const price = usdPad(c.price, PW);
    const chg = chalk.green(`+${c.change_pct.toFixed(2)}%`.padStart(CW));
    const fdvCol = hasFdv ? chalk.white(usdPlain(c.fdv).padStart(FW)) : '';
    const mcapCol = hasFdv
      ? chalk.white(usdPlain(c.market_cap).padStart(FW))
      : usdPad(c.market_cap, FW);
    const vol = usdPad(c.volume, FW);
    out += `  ${rank} ${sym} ${price} ${chg}${fdvCol ? ' ' + fdvCol : ''} ${mcapCol} ${vol}\n`;
  }

  // Losers
  out += `\n  ${chalk.red.bold('▼  Top Losers')}\n`;
  out += `  ${chalk.dim('─'.repeat(WW))}\n`;
  out += hdr + '\n';
  out += `  ${chalk.dim('─'.repeat(WW))}\n`;

  for (let i = 0; i < movers.losers.length; i++) {
    const c = movers.losers[i];
    const rank = String(i + 1).padStart(2);
    const sym = chalk.white(c.symbol.slice(0, 14).padEnd(14));
    const price = usdPad(c.price, PW);
    const chg = chalk.red(`${c.change_pct.toFixed(2)}%`.padStart(CW));
    const fdvCol = hasFdv ? chalk.white(usdPlain(c.fdv).padStart(FW)) : '';
    const mcapCol = hasFdv
      ? chalk.white(usdPlain(c.market_cap).padStart(FW))
      : usdPad(c.market_cap, FW);
    const vol = usdPad(c.volume, FW);
    out += `  ${rank} ${sym} ${price} ${chg}${fdvCol ? ' ' + fdvCol : ''} ${mcapCol} ${vol}\n`;
  }

  return out;
}

