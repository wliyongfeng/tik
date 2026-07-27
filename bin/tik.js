#!/usr/bin/env node
/**
 * tik — Crypto market data in your terminal.
 *
 * Usage: tik [symbol|coin-id] [days]
 *
 * Data sources (auto-fallback on error/rate-limit):
 *   1. Binance       — 1200 req/min, free, no key
 *   2. CoinMarketCap — 10k credits/mo, needs CMC_API_KEY
 *   3. MEXC / Gate   — great alt-coin coverage
 *   4. CoinGecko     — ~30 req/min, free, no key
 *   5. feixiaohao    — Chinese market data
 *   6. CoinCap       — 200 req/min, free, no key
 */

import chalk from 'chalk';
import { lookup, getMarketData, getChartData, getExchanges, getTopMovers, getFundingRate, getLastSource } from '../src/api.js';
import { drawChart, drawChartLines } from '../src/chart.js';
import { displayMarketInfo, displayExchanges, displayTopMovers, displayFundingRate } from '../src/display.js';

const SYMBOL = process.argv[2];
const TERM_WIDTH = process.stdout.columns || parseInt(process.env.COLUMNS) || 80;

function stripAnsi(s) {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\x1b\[[0-9;]*m/g, '');
}

function showHelp() {
  console.log(`
  ${chalk.bold.white('tik')} — ${chalk.dim('Crypto market data in your terminal')}

  ${chalk.bold('Usage:')}
    tik ${chalk.cyan('<symbol>')}           e.g. ${chalk.green('tik btc')}
    tik ${chalk.cyan('<symbol>')} ${chalk.cyan('<days>')}      e.g. ${chalk.green('tik eth 180')}
    tik ${chalk.cyan('top')}              24h top gainers & losers
    tik ${chalk.cyan('fund <symbol>')}     Binance futures funding rate

  ${chalk.bold('Options:')}
    ${chalk.cyan('-h, --help')}      Show this help
    ${chalk.cyan('<days>')}          Chart time range in days (default: 90, max: 365)

  ${chalk.bold('Data sources:')}
    ${chalk.dim('Binance → CoinMarketCap → MEXC/Gate → CoinGecko → feixiaohao → CoinCap')}

  ${chalk.bold('Examples:')}
    tik btc          Bitcoin
    tik eth          Ethereum
    tik sol 30       Solana, 30-day chart
    tik top          24h top 10 gainers & losers
    tik fund btc     BTC funding rate
`);
}

function spin(msg) {
  const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  let i = 0;
  const id = setInterval(() => {
    process.stderr.write(`\r  ${frames[i++ % frames.length]}  ${msg}`);
  }, 80);
  return {
    update: (m) => { msg = m; },
    stop: () => { clearInterval(id); process.stderr.write('\r' + ' '.repeat(msg.length + 10) + '\r'); },
  };
}

async function main() {
  if (!SYMBOL || SYMBOL === '-h' || SYMBOL === '--help' || SYMBOL === 'help') {
    showHelp();
    process.exit(0);
  }

  // --- `tik top` — 24h top gainers & losers ---
  if (SYMBOL === 'top') {
    const spinner = spin('Fetching 24h movers...');
    const movers = await getTopMovers();
    spinner.stop();
    const source = getLastSource();
    console.log(chalk.dim(`\n  Source: ${source || 'N/A'}  |  ${new Date().toLocaleString()}`));
    console.log(displayTopMovers(movers));
    console.log('');
    process.exit(0);
  }

  // --- `tik fund <symbol>` — Binance futures funding rate ---
  if (SYMBOL === 'fund' || SYMBOL === 'funding') {
    const target = process.argv[3];
    if (!target) {
      console.log(chalk.yellow('\n  Usage: tik fund <symbol>\n'));
      console.log(chalk.dim('  Example: tik fund btc\n'));
      process.exit(1);
    }
    const spinner = spin(`Fetching funding rate for ${target.toUpperCase()}...`);
    const fr = await getFundingRate(target);
    spinner.stop();

    if (!fr) {
      console.log(chalk.yellow(`\n  No Binance USDT perpetual contract found for "${target.toUpperCase()}".\n`));
      process.exit(0);
    }

    const source = getLastSource();
    console.log(chalk.dim(`\n  Source: ${source || 'N/A'}  |  ${new Date().toLocaleString()}`));
    console.log(`  ${chalk.bold.white(fr.symbol)}  ${chalk.dim(`(${fr.contract_symbol || fr.symbol + 'USDT'})`)}`);
    const fundingDisplay = displayFundingRate(fr);
    if (fundingDisplay) console.log(fundingDisplay);
    console.log('');
    process.exit(0);
  }

  const query = SYMBOL.trim();
  const symbol = query.toUpperCase();
  const days = Math.min(parseInt(process.argv[3]) || 90, 365);

  const spinner = spin('Looking up coin...');

  // Step 1: resolve symbol to confirm it exists
  let coin;
  try {
    coin = await lookup(query);
  } catch (e) {
    spinner.stop();
    console.log(chalk.red(`\n  Lookup failed: ${e.message}\n`));
    process.exit(1);
  }

  if (!coin) {
    spinner.stop();
    console.log(chalk.red(`\n  Coin not found: "${query}"\n`));
    console.log(chalk.dim('  Try the full name, e.g. "bitcoin" or "ethereum"\n'));
    process.exit(1);
  }

  // Step 2: fetch all data in parallel (each call independently falls back)
  spinner.update(`Fetching ${coin.symbol.toUpperCase()} data...`);
  const [data, chart, tickers, funding] = await Promise.all([
    getMarketData(query, coin.symbol),
    getChartData(query, coin.symbol, days),
    getExchanges(query, coin.symbol),
    getFundingRate(query),
  ]);

  spinner.stop();

  // Display
  const source = getLastSource();
  console.log(chalk.dim(`\n  Source: ${source || 'N/A'}  |  ${new Date().toLocaleString()}`));

  const marketStr = displayMarketInfo(data);
  const fundingStr = displayFundingRate(funding);
  const exchangeStr = displayExchanges(tickers);

  // Side-by-side layout: only when chart has enough width to be readable.
  // Full chart needs ~164 cols total. Compressed chart needs >= 50 cols.
  const MIN_CHART_W = 50;
  const fullChartLines = chart.prices.length ? drawChartLines(chart.prices, chart.volumes, data.symbol, days) : [];
  const fullChartW = fullChartLines.length ? Math.max(...fullChartLines.map(l => stripAnsi(l).length)) : 0;
  const infoLines = (marketStr + (fundingStr || '')).split('\n').filter(l => l !== '\r' && stripAnsi(l).trim().length > 0);
  const infoW = infoLines.length ? Math.max(...infoLines.map(l => stripAnsi(l).length)) : 0;
  const fullNeed = infoW + fullChartW + 4;          // need for full-size chart
  const minNeed = infoW + MIN_CHART_W + 4;           // need for compressed chart

  if (fullChartLines.length && infoLines.length && TERM_WIDTH >= fullNeed) {
    // Full-size chart fits
    renderSideBySide(infoLines, infoW, fullChartLines);
    if (exchangeStr) console.log(exchangeStr);
  } else if (fullChartLines.length && infoLines.length && TERM_WIDTH >= minNeed) {
    // Compressed chart — allocate all remaining space
    const availChartW = TERM_WIDTH - infoW - 6;
    const narrowLines = drawChartLines(chart.prices, chart.volumes, data.symbol, days, availChartW);
    renderSideBySide(infoLines, infoW, narrowLines);
    if (exchangeStr) console.log(exchangeStr);
  } else {
    verticalLayout();
  }

  function renderSideBySide(leftLines, lw, rightLines) {
    const n = Math.max(leftLines.length, rightLines.length);
    for (let i = 0; i < n; i++) {
      const left = leftLines[i] || '';
      const right = rightLines[i] || '';
      const pad = Math.max(2, lw - stripAnsi(left).length + 4);
      console.log(left + ' '.repeat(pad) + right);
    }
  }

  function verticalLayout() {
    console.log(marketStr);
    if (fundingStr) console.log(fundingStr);
    console.log(chart.prices.length ? drawChart(chart.prices, chart.volumes, data.symbol, days) : chalk.dim('  (No chart data)'));
    if (exchangeStr) console.log(exchangeStr);
  }

  console.log('');
}

(async () => {
  try {
    await main();
  } catch (err) {
    console.error(chalk.red(`\n  Error: ${err.message}\n`));
    process.exit(1);
  }
  process.exit(0);
})();
