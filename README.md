# tik

Crypto market data in your terminal — price, FDV, market cap, K-line chart, exchanges.

```bash
tik btc
```

## Install

```bash
git clone <this-repo>
cd tik
pnpm install
npm install -g .
```

Requires **Node.js >= 18**.

## Usage

```bash
tik <symbol>           # 90-day chart (default)
tik <symbol> <days>    # custom range (max 365)
```

```bash
tik btc       # Bitcoin
tik eth 180   # Ethereum, 180-day chart
tik sol 30    # Solana, 30-day chart
tik -h        # Help
```

## Output

Each query displays:

| Section | Content |
|---------|---------|
| **Market info** | Price, 24h high/low, change %, market cap, FDV, 24h volume, circulating/max supply, ATH |
| **K-line chart** | Terminal-rendered price line (green up / red down) + volume bars |
| **Exchanges** | Top 3 by volume + reputation, with trading pairs |

## Data sources

Free APIs, no key required. Auto-fallback on rate limit or network error.

| Source | Rate limit | Provides |
|--------|-----------|----------|
| [Binance](https://api.binance.com) | 1,200 req/min | Price, 24h stats, K-line chart |
| [CoinGecko](https://www.coingecko.com/en/api) | ~30 req/min | Market cap, FDV, supply, ATH, exchanges |
| [CoinCap](https://docs.coincap.io) | 200 req/min | Full market data (fallback) |

## How it works

```
tik btc
  ├─ Lookup: Bance → CoinGecko → CoinCap
  ├─ Price/Chart: Binance (preferred, best limits)
  │     CoinGecko fills in market cap / supply / ATH
  └─ Exchanges: CoinGecko, ranked by volume + reputation
```

Proxy support: automatically detects `http_proxy` / `https_proxy` (both upper and lowercase).

## Files

```
tik/
├── bin/tik.js              # CLI entry point
├── src/
│   ├── api.js              # Multi-source orchestrator + fallback
│   ├── chart.js            # Terminal K-line rendering (asciichart)
│   ├── display.js          # Market info + exchange table formatting
│   ├── fetch.js            # HTTP client with proxy support
│   └── sources/
│       ├── binance.js      # Binance public API source
│       ├── coincap.js      # CoinCap API source
│       └── coingecko.js    # CoinGecko API source
├── package.json
└── pnpm-lock.yaml
```

## License

MIT
