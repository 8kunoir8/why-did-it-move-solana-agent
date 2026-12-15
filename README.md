# Why Did It Move? — Solana Token Due-Diligence Agent

Paste a Solana token mint address (or pick a trending pool). The agent fetches CoinGecko onchain market data plus Solana RPC account data and produces a grounded, evidence-labelled report: what moved, likely drivers, and structural risk flags.

**Research only.** No trading, no wallet connection, no fund movement, no profit promises.

**Live demo:** https://why-did-it-move.kunoirnest.workers.dev
**Repo:** https://github.com/8kunoir8/why-did-it-move-solana-agent

![Home](docs/screenshots/01-home.png)
![Trending Solana pools](docs/screenshots/02-trending.png)
![Live JUP report](docs/screenshots/03-jup-report.png)
![High-risk sample example](docs/screenshots/04-risk-example.png)

## Run locally

Requires Node.js 20+ (uses built-in `fetch`, zero npm dependencies).

```bash
cp .env.example .env   # optional — app also runs without a key, see below
npm start              # http://localhost:4173
npm test
```

Try: JUP `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN`, USDC, wSOL, BONK presets on the home page, **Sample** for labelled sample data, or **Risk example** for a labelled high-risk structure. Deep links work too: `/?mint=<mint>`, `/?sample=1`, `/?sample=risk`.

## Environment

See `.env.example`. Never commit a real key (`.env` is gitignored).

| Variable | Meaning |
|---|---|
| `COINGECKO_API_KEY` | CoinGecko Analyst/Lite/Pro key (or Demo key). Optional at runtime. |
| `COINGECKO_API_TYPE` | `pro` (default, Analyst/Lite/Pro) or `demo`. |
| `SOLANA_RPC_URL` | Solana RPC endpoint. Defaults to public mainnet-beta. |
| `PORT` | Local port, default `4173`. |

## How CoinGecko API is used

- **With a key (primary path):** CoinGecko Onchain API
  - `GET /onchain/networks/solana/tokens/{mint}?include=top_pools` — token price, FDV, market cap, 24h volume, top-pool liquidity, 1h/6h/24h price change, transaction counts.
  - `GET /onchain/networks/solana/trending_pools` — trending Solana pools picker.
  - Analyst/Lite/Pro: host `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`. Demo: host `https://api.coingecko.com/api/v3`, header `x-cg-demo-api-key`. Onchain endpoints return `401` without a key (verified 12 Dec 2026).
- **Without a key (graceful fallback):** GeckoTerminal public API (by CoinGecko), keyless and rate-limited:
  - `GET https://api.geckoterminal.com/api/v2/networks/solana/tokens/{mint}/pools`
  - `GET https://api.geckoterminal.com/api/v2/networks/solana/trending_pools`
  - The UI labels which source served each report. A clearly-labelled **Sample** mode also works fully offline.
  - Hourly OHLCV closes for the top pool power the 24h sparkline (`/onchain/networks/solana/pools/{pool}/ohlcv/hour`, or the GeckoTerminal equivalent keyless).
  - If CoinGecko/GeckoTerminal rate-limits the demo host (HTTP 429), requests retry with backoff and a clearly-labelled DexScreener fallback keeps the demo alive; CoinGecko remains the primary source and takes over automatically once `COINGECKO_API_KEY` is set.
- **Attribution:** “Data by CoinGecko” is shown in the footer and on every report, with fetch timestamp.

## How Solana is used

Live Solana mainnet data via JSON-RPC (`SOLANA_RPC_URL`, public mainnet-beta by default, with public RPC fallbacks if an endpoint rate-limits), read-only:

- `getTokenSupply` — circulating/total supply and decimals for the mint.
- `getAccountInfo` (`jsonParsed`) — mint authority, freeze authority, owner program, current slot.
- `getTokenLargestAccounts` — holder concentration: top-1/top-5/top-10 share of supply, shown as **aggregates only** (individual wallet addresses are discarded server-side and never shown). The official public endpoint disables this method and several free providers block it, so when every RPC lane fails the report falls back to clearly-labelled RugCheck public-report top-holder percentages (percentages only), and shows an honest “unknown” state instead of a fabricated figure when neither source responds.

These drive the authority and concentration risk flags (active mint/freeze authority = high flag; very high top-10 concentration = high flag). No signing, no transactions, no real funds required.

## How the agent reasons

Deterministic, evidence-labelled rules over the fetched data (no invented causes):

- Move summary from 1h/6h/24h pool price changes, including intra-day reversals.
- Volume-vs-liquidity ratio and 24h transaction count as participation evidence.
- Risk flags: thin liquidity, volume churn, large moves, active mint/freeze authority, single-pool dependence, FDV vs market-cap gap, holder concentration (top-1/5/10 supply share, aggregates only).
- A 0–100 diligence score derived only from those flags, plus an explicit “what this cannot prove” note.

## Deploy (live demo)

Live demo runs on Cloudflare Workers: https://why-did-it-move.kunoirnest.workers.dev

```bash
node scripts/build-worker.mjs   # bundles lib/ + public/ into worker.js
wrangler deploy                  # uses wrangler.toml, worker name: why-did-it-move
wrangler secret put COINGECKO_API_KEY    # when the Analyst key arrives; never commit it
wrangler secret put COINGECKO_API_TYPE   # value: pro
```

API responses are edge-cached for 5 minutes to respect upstream rate limits. Any Node host also works (Render / Railway / Fly.io): start command `npm start`, set the same env vars. A `vercel.json` + `api/index.js` wrapper is included for Vercel-style serverless deploys.

## Built during the hackathon

Built from 12 Dec 2026 for the Superteam Long Tail hackathon (CoinGecko AI Agents track). Solo project.

## Disclaimer

Educational research tool. Market data can be delayed or incomplete, especially for new/thin tokens. Not financial advice.
