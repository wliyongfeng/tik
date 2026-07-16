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
 * Build sampled data + chart lines. Returns {lines: string[], last, first, maxVol}.
 */
function buildChartData(prices, volumes, label, days, chartWidth = CHART_WIDTH) {
  // Shorter label for narrow charts
  const title = chartWidth < 60 ? label : `Price Chart (${label})`;
  const innerW = chartWidth; // usable chart area width
  const step = Math.max(1, Math.floor(prices.length / innerW));
  const sampled = [];
  const sampledVols = [];
  for (let i = 0; i < prices.length; i += step) {
    const chunk = prices.slice(i, Math.min(i + step, prices.length));
    sampled.push(chunk.reduce((a, b) => a + b, 0) / chunk.length);
    const vChunk = volumes.slice(i, Math.min(i + step, volumes.length));
    sampledVols.push(vChunk.reduce((a, b) => a + b, 0));
  }

  const first = sampled[0];
  const last = sampled[sampled.length - 1];
  const up = last >= first;

  const priceChart = asciichart.plot(sampled, {
    height: PRICE_HEIGHT,
    colors: [up ? asciichart.green : asciichart.red],
    format: (x) => (x === sampled[0] ? fmtAxis(x) : ''),
  });

  const maxVol = Math.max(...sampledVols, 1);
  const volBars = [];
  for (let row = VOL_HEIGHT - 1; row >= 0; row--) {
    let line = ' '.repeat(2);
    for (let i = 0; i < sampledVols.length; i++) {
      const h = Math.round((sampledVols[i] / maxVol) * VOL_HEIGHT);
      line += h > row ? '▅' : ' ';
    }
    volBars.push(line);
  }

  const now = new Date();
  const rangeStr = `${days}d  |  ${new Date(now - days * 86400000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} — ${now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;

  // Build header/footer lines with dynamic width
  const dashW = Math.max(1, innerW - title.length - 3);
  const header = `╭─ ${title} ${'─'.repeat(dashW)}╮`;

  const volLabel = `│  Volume${' '.repeat(Math.max(0, innerW - 8))}│`;
  const footer = `╰${'─'.repeat(innerW + 5)}╯`;

  const lines = [];
  lines.push(header);
  lines.push(...priceChart.split('\n'));
  lines.push(volLabel);
  lines.push(...volBars.map(l => `│${l} │`));
  lines.push(footer);
  lines.push(`   ${rangeStr}`);
  lines.push(`   Vol max: ${fmtVol(maxVol)}     Price: ${fmtAxis(first)} → ${fmtAxis(last)}`);

  return { lines, first, last, maxVol };
}

/**
 * Render chart as a single string (vertical layout).
 */
export function drawChart(prices, volumes, label, days) {
  if (!prices.length) return '  (No chart data)';
  const { lines } = buildChartData(prices, volumes, label, days);
  return '\n  ' + lines.join('\n  ') + '\n';
}

/**
 * Render chart as an array of lines (for side-by-side layout).
 * Pass chartWidth to control the chart width (default 78).
 */
export function drawChartLines(prices, volumes, label, days, chartWidth) {
  if (!prices.length) return ['  (No chart data)'];
  const { lines } = buildChartData(prices, volumes, label, days, chartWidth);
  return lines.map(l => '  ' + l);
}

export { fmtAxis, fmtVol };
