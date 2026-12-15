// Why Did It Move? — core analysis logic (no trading, no fund movement)
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isValidMint = (s) => typeof s === 'string' && BASE58.test(s.trim());
export const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };

export function riskFlags({ liquidityUsd, volume24h, priceChange24h, mintAuthority, freezeAuthority, poolCount, fdv, marketCap, sample, chainKnown }) {
  const flags = [];
  if (sample === false && chainKnown === false) flags.push({ level: 'medium', text: 'Solana RPC checks unavailable right now (public endpoints rate-limited) — mint/freeze authority not verified in this report. Retry in a minute.' });
  if (liquidityUsd != null && liquidityUsd < 10000) flags.push({ level: 'high', text: `Very thin top-pool liquidity ($${Math.round(liquidityUsd).toLocaleString()}). Small trades can move price a lot.` });
  else if (liquidityUsd != null && liquidityUsd < 100000) flags.push({ level: 'medium', text: `Thin top-pool liquidity ($${Math.round(liquidityUsd).toLocaleString()}).` });
  if (liquidityUsd && volume24h && volume24h / liquidityUsd > 3) flags.push({ level: 'medium', text: `24h volume is ${(volume24h / liquidityUsd).toFixed(1)}x top-pool liquidity — churn is high relative to depth.` });
  if (priceChange24h != null && Math.abs(priceChange24h) >= 50) flags.push({ level: 'medium', text: `Large 24h move (${priceChange24h.toFixed(1)}%). Momentum can reverse quickly.` });
  if (mintAuthority) flags.push({ level: 'high', text: 'Mint authority is still active — supply can be increased by the authority holder.' });
  if (freezeAuthority) flags.push({ level: 'high', text: 'Freeze authority is still active — token accounts can be frozen by the authority holder.' });
  if (poolCount != null && poolCount <= 1) flags.push({ level: 'medium', text: 'Only one indexed DEX pool found — price depends on a single venue.' });
  if (fdv && marketCap && fdv > marketCap * 3) flags.push({ level: 'low', text: 'FDV is much larger than market cap — future unlocks/emissions may matter.' });
  if (!flags.length) flags.push({ level: 'low', text: 'No major structural flags from the checks run. This is not a safety guarantee.' });
  return flags;
}

export function drivers({ priceChange1h, priceChange6h, priceChange24h, volume24h, liquidityUsd, txns24h }) {
  const out = [];
  const dir = (v) => v == null ? null : v > 1 ? 'up' : v < -1 ? 'down' : 'flat';
  if (priceChange24h != null) out.push({ title: `24h price ${dir(priceChange24h)} ${Math.abs(priceChange24h).toFixed(2)}%`, evidence: `Top-pool price change (24h) reported by CoinGecko/GeckoTerminal onchain data.` });
  if (priceChange1h != null && priceChange6h != null && Math.sign(priceChange1h) !== Math.sign(priceChange6h) && Math.abs(priceChange1h) > 2)
    out.push({ title: 'Recent reversal inside the day', evidence: `1h ${priceChange1h.toFixed(2)}% vs 6h ${priceChange6h.toFixed(2)}% — the latest hour is moving against the 6h trend.` });
  if (volume24h && liquidityUsd) out.push({ title: volume24h / liquidityUsd > 1 ? 'Volume is large versus liquidity' : 'Volume is modest versus liquidity', evidence: `24h volume $${Math.round(volume24h).toLocaleString()} vs top-pool liquidity $${Math.round(liquidityUsd).toLocaleString()} (ratio ${(volume24h / liquidityUsd).toFixed(2)}x).` });
  if (txns24h) out.push({ title: `${txns24h.toLocaleString()} pool transactions in 24h`, evidence: 'Buy + sell transaction count on the top pool. High counts with a big move suggest broad participation; low counts suggest a few wallets drove it.' });
  out.push({ title: 'What this cannot prove', evidence: 'Pool data shows what traded, not why. News, listings, unlocks, or a single large wallet can all look similar onchain. Verify before acting.' });
  return out;
}

export function buildReport(input) {
  const flags = riskFlags(input);
  const score = Math.max(0, 100 - flags.reduce((a, f) => a + (f.level === 'high' ? 30 : f.level === 'medium' ? 15 : 5), 0));
  return { ...input, drivers: drivers(input), riskFlags: flags, diligenceScore: score,
    verdict: score >= 80 ? 'Cleaner structure — still do your own research.' : score >= 55 ? 'Mixed — size and timing matter a lot here.' : 'Fragile structure — treat any move as high-risk.' };
}
