import { buildReport, num, holderConcentration, holderConcentrationFromPcts } from './analyze.js';

// Env comes from process.env on Node, or the Worker `env` binding on Cloudflare.
const envOf = (env) => env || globalThis.process?.env || {};
const cgKey = (env) => envOf(env).COINGECKO_API_KEY || '';
const cgType = (env) => (envOf(env).COINGECKO_API_TYPE || 'pro').toLowerCase();
const rpcUrl = (env) => envOf(env).SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
export const hasKey = (env) => Boolean(cgKey(env));

async function getJson(url, headers = {}, retries = 2) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'why-did-it-move/0.1 (Superteam Long Tail hackathon)', ...headers }, signal: AbortSignal.timeout(12000) });
    if (r.ok) return r.json();
    if (r.status === 429 && i < retries) { await new Promise((res) => setTimeout(res, 1500 * (i + 1))); continue; }
    throw new Error(`${r.status} ${url.split('?')[0]}`);
  }
}

// Last-resort fallback if CoinGecko/GeckoTerminal rate-limits the demo host (429).
// Clearly labelled in the report; CoinGecko remains the primary source.
async function dexScreener(mint) {
  const j = await getJson(`https://api.dexscreener.com/latest/dex/tokens/${mint}`);
  const pairs = (j?.pairs || []).filter((x) => x.chainId === 'solana')
    .sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));
  if (!pairs.length) throw new Error('No Solana pairs found for this mint');
  const p = pairs[0]; const isBase = p.baseToken?.address === mint;
  return { source: 'DexScreener fallback (CoinGecko/GeckoTerminal rate-limited this host; add COINGECKO_API_KEY for CoinGecko Onchain)',
    name: isBase ? p.baseToken?.name : p.quoteToken?.name, symbol: isBase ? p.baseToken?.symbol : p.quoteToken?.symbol,
    priceUsd: num(isBase ? p.priceUsd : null), fdv: num(p.fdv), marketCap: num(p.marketCap),
    volume24h: num(p.volume?.h24), liquidityUsd: num(p.liquidity?.usd),
    poolName: `${p.baseToken?.symbol} / ${p.quoteToken?.symbol}`, poolAddress: p.pairAddress,
    priceChange1h: num(p.priceChange?.h1), priceChange6h: num(p.priceChange?.h6), priceChange24h: num(p.priceChange?.h24),
    txns24h: p.txns?.h24 ? (p.txns.h24.buys || 0) + (p.txns.h24.sells || 0) : null, poolCount: pairs.length };
}
function cgBase(env) {
  const pro = cgType(env) !== 'demo';
  return { pro, base: pro ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3',
    headers: pro ? { 'x-cg-pro-api-key': cgKey(env) } : { 'x-cg-demo-api-key': cgKey(env) } };
}

async function coingeckoOnchain(mint, env) {
  if (!cgKey(env)) return null;
  const { pro, base, headers } = cgBase(env);
  const j = await getJson(`${base}/onchain/networks/solana/tokens/${mint}?include=top_pools`, headers);
  const a = j?.data?.attributes || {};
  const pool = (j?.included || []).find((x) => x.type === 'pool')?.attributes || {};
  return { source: `CoinGecko Onchain API (${pro ? 'Analyst/Pro' : 'Demo'} key)`, name: a.name, symbol: a.symbol,
    priceUsd: num(a.price_usd), fdv: num(a.fdv_usd), marketCap: num(a.market_cap_usd), volume24h: num(a.volume_usd?.h24),
    liquidityUsd: num(pool.reserve_in_usd), poolName: pool.name, poolAddress: pool.address,
    priceChange1h: num(pool.price_change_percentage?.h1), priceChange6h: num(pool.price_change_percentage?.h6), priceChange24h: num(pool.price_change_percentage?.h24),
    txns24h: pool.transactions?.h24 ? (pool.transactions.h24.buys || 0) + (pool.transactions.h24.sells || 0) : null, poolCount: (j?.included || []).length || null };
}

async function geckoTerminal(mint) {
  const j = await getJson(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}/pools?page=1`);
  const pools = j?.data || [];
  if (!pools.length) throw new Error('No indexed Solana DEX pools for this mint');
  const p = pools[0].attributes;
  const baseId = pools[0].relationships?.base_token?.data?.id || '';
  const isBase = baseId.endsWith(mint);
  return { source: 'GeckoTerminal public API (by CoinGecko, keyless fallback — add COINGECKO_API_KEY for CoinGecko Onchain)',
    name: null, symbol: (p.name || '').split(' / ')[isBase ? 0 : 1] || null,
    priceUsd: num(isBase ? p.base_token_price_usd : p.quote_token_price_usd), fdv: num(p.fdv_usd), marketCap: num(p.market_cap_usd),
    volume24h: num(p.volume_usd?.h24), liquidityUsd: num(p.reserve_in_usd), poolName: p.name,
    poolAddress: pools[0].id.replace('solana_', ''),
    priceChange1h: num(p.price_change_percentage?.h1), priceChange6h: num(p.price_change_percentage?.h6), priceChange24h: num(p.price_change_percentage?.h24),
    txns24h: p.transactions?.h24 ? (p.transactions.h24.buys || 0) + (p.transactions.h24.sells || 0) : null, poolCount: pools.length };
}

// Hourly OHLCV closes (oldest to newest) for the top pool, for the sparkline. Best-effort.
async function ohlcvCloses(poolAddress, env) {
  if (!poolAddress) return null;
  try {
    let j;
    if (cgKey(env)) { const { base, headers } = cgBase(env);
      j = await getJson(`${base}/onchain/networks/solana/pools/${poolAddress}/ohlcv/hour?aggregate=1&limit=24`, headers); }
    else j = await getJson(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${poolAddress}/ohlcv/hour?aggregate=1&limit=24`);
    const list = j?.data?.attributes?.ohlcv_list || [];
    const closes = list.map((c) => num(c[4])).filter((v) => v != null).reverse();
    return closes.length >= 2 ? closes : null;
  } catch { return null; }
}

// Raw integer supply string -> UI amount string using decimals (no float rounding).
function uiSupply(raw, decimals) {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw) || decimals == null) return null;
  const s = raw.padStart(decimals + 1, '0');
  const whole = s.slice(0, s.length - decimals) || '0';
  const frac = decimals ? s.slice(s.length - decimals).replace(/0+$/, '') : '';
  return frac ? `${whole}.${frac}` : whole;
}

async function solanaRpc(mint, env) {
  // Public RPCs rate-limit shared demo-host egress IPs, so try several free endpoints.
  const endpoints = [...new Set([rpcUrl(env), 'https://solana-rpc.publicnode.com', 'https://solana.drpc.org',
    'https://rpc.ankr.com/solana', 'https://api.mainnet-beta.solana.com'])];
  const call = async (method, params, eps = endpoints, timeoutMs = 6000) => {
    let lastErr;
    for (const ep of eps) {
      try {
        const r = await fetch(ep, { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(timeoutMs) });
        const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  };
  // getTokenLargestAccounts is disabled/rate-limited on the official public
  // endpoint and blocked by several free providers, so try providers known to
  // serve it first, then the general fallback chain. Failure => honest unknown.
  const largestEndpoints = [...new Set([
    ...(envOf(env).SOLANA_RPC_URL ? [rpcUrl(env)] : []),
    'https://public.rpc.solanavibestation.com', 'https://solana-mainnet.gateway.tatum.io',
    'https://rpc.magicblock.app/mainnet',
    'https://endpoints.omniatech.io/v1/sol/mainnet/public', ...endpoints])];
  const [supply, acct, largest] = await Promise.all([
    call('getTokenSupply', [mint]).catch(() => null),
    call('getAccountInfo', [mint, { encoding: 'jsonParsed' }]).catch(() => null),
    call('getTokenLargestAccounts', [mint], largestEndpoints, 4500).catch(() => null),
  ]);
  const info = acct?.value?.data?.parsed?.info || {};
  const decimals = supply?.value?.decimals ?? info.decimals ?? null;
  // Privacy-aware: keep ONLY raw amounts; account addresses are discarded here
  // and never reach the API response or UI.
  const amounts = Array.isArray(largest?.value) ? largest.value.map((a) => a?.amount).filter((a) => typeof a === 'string') : null;
  const supplyRaw = supply?.value?.amount ?? (typeof info.supply === 'string' ? info.supply : null);
  let concentration = (amounts && amounts.length && holderConcentration(amounts, supplyRaw)) || null;
  if (!concentration) {
    // Labelled fallback: RugCheck public report top-holder percentages.
    // Only pct values are read; owner/address fields are discarded.
    try {
      const r = await fetch(`https://api.rugcheck.xyz/v1/tokens/${mint}/report`,
        { headers: { accept: 'application/json', 'user-agent': 'why-did-it-move/0.1 (Superteam Long Tail hackathon)' }, signal: AbortSignal.timeout(9000) });
      if (r.ok) { const j = await r.json();
        concentration = holderConcentrationFromPcts((j?.topHolders || []).map((h) => h?.pct), 'RugCheck public report fallback'); }
    } catch { /* stays unknown below */ }
  }
  concentration = concentration
    || { status: 'unknown', top1Pct: null, top5Pct: null, top10Pct: null, accountsReturned: 0,
      note: 'Holder concentration unknown — Solana RPC getTokenLargestAccounts did not respond (public endpoints often block or rate-limit this method, including for some Token-2022 mints) and no fallback report was available. This is not evidence the supply is widely distributed.' };
  return { slot: acct?.context?.slot ?? null,
    holderConcentration: concentration,
    // getAccountInfo parsed info carries raw supply too — use it when getTokenSupply is rate-limited.
    supply: supply?.value?.uiAmountString ?? uiSupply(info.supply, decimals),
    decimals,
    mintAuthority: info.mintAuthority ?? null, freezeAuthority: info.freezeAuthority ?? null,
    ownerProgram: acct?.value?.owner ?? null, chainKnown: Boolean(acct?.value) };
}

export const SAMPLE = { sample: true, mint: 'SAMPLEmint1111111111111111111111111111111', name: 'Sample Token (labelled sample data)', symbol: 'SAMPLE',
  priceUsd: 0.042, priceChange1h: 3.2, priceChange6h: 11.5, priceChange24h: 28.4, volume24h: 840000, liquidityUsd: 210000,
  fdv: 42000000, marketCap: 18000000, poolName: 'SAMPLE / SOL', poolAddress: 'SamplePool111111111111111111111111111111', poolCount: 4, txns24h: 5210,
  supply: '1000000000', decimals: 6, mintAuthority: null, freezeAuthority: null, slot: null,
  holderConcentration: { status: 'known', top1Pct: 8.0, top5Pct: 22.0, top10Pct: 31.0, accountsReturned: 20, note: 'SAMPLE aggregates: share of supply in largest token accounts. Individual wallets are not shown.' },
  ohlcvCloses: [0.0327,0.0331,0.0329,0.0338,0.0345,0.0341,0.0352,0.0360,0.0356,0.0368,0.0375,0.0381,0.0377,0.0389,0.0396,0.0402,0.0398,0.0407,0.0413,0.0409,0.0416,0.0421,0.0418,0.0420],
  source: 'SAMPLE DATA — not live. Add COINGECKO_API_KEY or use a real mint for live data.' };

export const RISK_SAMPLE = { sample: true, mint: 'RISKSAMPLEmint111111111111111111111111111', name: 'Risk Sample (labelled sample data)', symbol: 'RISKY',
  priceUsd: 0.0012, priceChange1h: -18.4, priceChange6h: 42.0, priceChange24h: 186.0, volume24h: 420000, liquidityUsd: 6500,
  fdv: 48000000, marketCap: 900000, poolName: 'RISKY / SOL', poolAddress: 'RiskSamplePool11111111111111111111111111', poolCount: 1, txns24h: 312,
  supply: '40000000000', decimals: 6, mintAuthority: 'SampleMintAuthority11111111111111111111111', freezeAuthority: 'SampleFreezeAuthority111111111111111111111', slot: null,
  holderConcentration: { status: 'known', top1Pct: 38.0, top5Pct: 71.0, top10Pct: 88.0, accountsReturned: 20, note: 'SAMPLE aggregates: share of supply in largest token accounts. Individual wallets are not shown.' },
  ohlcvCloses: [0.00042,0.00045,0.00044,0.00051,0.00049,0.00058,0.00055,0.00066,0.00072,0.00069,0.00084,0.00097,0.00112,0.00131,0.00148,0.00139,0.00155,0.00171,0.00163,0.00152,0.00144,0.00136,0.00127,0.00120],
  source: 'SAMPLE DATA (high-risk example) — not live. Shows how the flags fire on a fragile structure.' };

export async function analyzeMint(mint, { sample = false, env } = {}) {
  if (sample === 'risk') return buildReport({ ...RISK_SAMPLE, fetchedAt: new Date().toISOString() });
  if (sample) return buildReport({ ...SAMPLE, fetchedAt: new Date().toISOString() });
  let market, marketError = null;
  try { market = await coingeckoOnchain(mint, env); } catch (e) { marketError = e.message; }
  if (!market) { try { market = await geckoTerminal(mint); } catch (e) { marketError = `${marketError ? marketError + '; ' : ''}${e.message}`; } }
  if (!market) { try { market = await dexScreener(mint); } catch (e) { marketError = `${marketError}; ${e.message}`; } }
  if (!market) throw new Error(`Could not fetch market data: ${marketError}. Check the mint address, or try Sample mode.`);
  const [chain, closes] = await Promise.all([
    solanaRpc(mint, env).catch(() => ({})),
    ohlcvCloses(market.poolAddress, env),
  ]);
  return buildReport({ mint, sample: false, fetchedAt: new Date().toISOString(), ...market, ...chain, ohlcvCloses: closes });
}

export async function trending(env) {
  if (cgKey(env)) {
    const { base, headers } = cgBase(env);
    const j = await getJson(`${base}/onchain/networks/solana/trending_pools?page=1`, headers);
    return { source: 'CoinGecko Onchain trending pools', fetchedAt: new Date().toISOString(), pools: mapPools(j?.data || []) };
  }
  const j = await getJson('https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1');
  return { source: 'GeckoTerminal trending pools (by CoinGecko)', fetchedAt: new Date().toISOString(), pools: mapPools(j?.data || []) };
}
function mapPools(data) {
  return data.slice(0, 8).map((p) => ({ name: p.attributes?.name, poolAddress: (p.id || '').replace('solana_', ''),
    baseMint: (p.relationships?.base_token?.data?.id || '').replace('solana_', ''),
    priceUsd: num(p.attributes?.base_token_price_usd), change24h: num(p.attributes?.price_change_percentage?.h24),
    volume24h: num(p.attributes?.volume_usd?.h24), liquidityUsd: num(p.attributes?.reserve_in_usd) }));
}
