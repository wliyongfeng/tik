/**
 * Terminal chart rendering — K-line price chart + volume bars.
 * Uses asciichart for the price line and simple ASCII bars for volume.
 */
import asciichart from 'asciichart';

const CHART_WIDTH = 78;
const PRICE_HEIGHT = 14;
const VOL_HEIGHT = 5;

/**
 * Format a number compactly for axis labels.
 */
function fmtAxis(n) {
  if (n == null || isNaN(n)) return '';
  if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(2)}K`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n >= 0.01) return `$${n.toFixed(4)}`;
  if (n >= 0.0001) return `$${n.toFixed(6)}`;
  if (n > 0) return `$${n.toExponential(2)}`;
  return '$0';
}

function fmtVol(n) {
  if (n == null || isNaN(n)) return '';
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toFixed(0);
}

/**
 * Draw a complete panel: price-line chart on top, volume bars below.
 *
 * @param {number[]} prices  - closing/daily price array
 * @param {number[]} volumes  - daily volume array (same length)
 * @param {string}   label   - coin label for header
 * @param {number}   days    - time span in days
 * @returns {string} multi-line chart string
 */
export function drawChart(prices, volumes, label, days) {
  if (!prices.length) return '  (No chart data)';

  // Down-sample when data points exceed chart width
  const step = Math.max(1, Math.floor(prices.length / CHART_WIDTH));
  const sampled = [];
  const sampledVols = [];
  for (let i = 0; i < prices.length; i += step) {
    const chunk = prices.slice(i, Math.min(i + step, prices.length));
    sampled.push(chunk.reduce((a, b) => a + b, 0) / chunk.length);

    const vChunk = volumes.slice(i, Math.min(i + step, volumes.length));
    sampledVols.push(vChunk.reduce((a, b) => a + b, 0));
  }

  // Color: green if price went up over the period, red if down
  const first = sampled[0];
  const last = sampled[sampled.length - 1];
  const up = last >= first;

  const priceChart = asciichart.plot(sampled, {
    height: PRICE_HEIGHT,
    colors: [up ? asciichart.green : asciichart.red],
    format: (x) => {
      // Only print axis labels at a few positions
      if (x === sampled[0]) return fmtAxis(x);
      return '';
    },
  });

  // Volume bars
  const maxVol = Math.max(...sampledVols, 1);
  const volBars = [];
  for (let row = VOL_HEIGHT - 1; row >= 0; row--) {
    let line = ' '.repeat(2);
    for (let i = 0; i < sampledVols.length; i++) {
      const h = Math.round((sampledVols[i] / maxVol) * VOL_HEIGHT);
      if (h > row) {
        // Choose bar char based on price direction at that point
        const prev = i > 0 ? sampled[i - 1] : sampled[i];
        const curr = sampled[i];
        line += curr >= prev ? '▅' : '▅';
      } else {
        line += ' ';
      }
    }
    volBars.push(line);
  }

  const now = new Date();
  const rangeStr = `${days}d  |  ${new Date(now - days * 86400000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} — ${now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;

  let out = '';
  out += `\n  ╭─ Price Chart (${label}) ───────────────────────────────────────────╮\n`;
  out += priceChart;
  out += `  │  Volume${' '.repeat(70)}│\n`;
  out += volBars.map(l => `  │${l} │`).join('\n') + '\n';
  out += `  ╰───────────────────────────────────────────────────────────────────╯\n`;
  out += `     ${rangeStr}\n`;
  out += `     Vol max: ${fmtVol(maxVol)}     Price: ${fmtAxis(first)} → ${fmtAxis(last)}\n`;

  return out;
}

export { fmtAxis, fmtVol };
