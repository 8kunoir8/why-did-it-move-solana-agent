// Why Did It Move? — core analysis logic (no trading, no fund movement)
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isValidMint = (s) => typeof s === 'string' && BASE58.test(s.trim());
export const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };

// Holder concentration from largest token-account amounts (raw integer strings)
// vs raw supply. Aggregates ONLY: account addresses never enter the report.
// Returns null when data is missing/invalid — caller renders honest 'unknown'.
export function holderConcentration(amounts, supplyRaw) {
  if (!Array.isArray(amounts) || !amounts.length) return null;
  if (typeof supplyRaw !== 'string' || !/^\d+$/.test(supplyRaw)) return null;
  let supply; try { supply = BigInt(supplyRaw); } catch { return null; }
  if (supply <= 0n) return null;
  const vals = [];
  for (const a of amounts) {
    if (typeof a !== 'string' || !/^\d+$/.test(a)) return null;
    vals.push(BigInt(a));
  }
  vals.sort((x, y) => (x < y ? 1 : x > y ? -1 : 0));
  const pct = (n) => {
    const sum = vals.slice(0, n).reduce((acc, v) => acc + v, 0n);
    // basis points via BigInt, then to percent with 2dp — no float supply math
    return Number((sum * 10000n) / supply) / 100;
  };
  return { status: 'known', top1Pct: pct(1), top5Pct: pct(5), top10Pct: pct(10),
    accountsReturned: vals.length,
    note: 'Share of total supply held by the largest token accounts (Solana RPC getTokenLargestAccounts). Aggregates only — individual wallets are not shown. Largest accounts often include pool/vault/treasury accounts, so this is a concentration signal, not proof of one owner.' };
}

// Fallback when every public RPC lane blocks getTokenLargestAccounts:
// aggregate top-holder percentages from a labelled third-party report.
// Percentages only — holder identities are never carried into the report.
export function holderConcentrationFromPcts(pcts, sourceLabel) {
  if (!Array.isArray(pcts) || !pcts.length) return null;
  const vals = pcts.map((p) => num(p)).filter((p) => p != null && p >= 0 && p <= 100);
  if (!vals.length || vals.length !== pcts.length) return null;
  vals.sort((a, b) => b - a);
  const sum = (n) => Math.round(vals.slice(0, n).reduce((a, v) => a + v, 0) * 100) / 100;
  if (sum(10) > 100.5) return null;
  return { status: 'known', top1Pct: sum(1), top5Pct: sum(5), top10Pct: sum(10),
    accountsReturned: vals.length,
    note: `Share of total supply held by the largest token accounts (${sourceLabel}; Solana RPC getTokenLargestAccounts is blocked/rate-limited on public endpoints). Aggregates only — individual wallets are not shown. Largest accounts often include pool/vault/treasury accounts, so this is a concentration signal, not proof of one owner.` };
}

export function riskFlags({ liquidityUsd, volume24h, priceChange24h, mintAuthority, freezeAuthority, poolCount, fdv, marketCap, sample, chainKnown, holderConcentration: hc }) {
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
  if (hc?.status === 'known' && hc.top10Pct != null) {
    if (hc.top10Pct >= 80) flags.push({ level: 'high', text: `Very high holder concentration: top 10 token accounts hold ${hc.top10Pct.toFixed(2)}% of supply (top 1: ${hc.top1Pct.toFixed(2)}%). A few accounts can dominate float — though pool/vault accounts may be included.` });
    else if (hc.top10Pct >= 50) flags.push({ level: 'medium', text: `High holder concentration: top 10 token accounts hold ${hc.top10Pct.toFixed(2)}% of supply (top 1: ${hc.top1Pct.toFixed(2)}%). Pool/vault accounts may be included.` });
    else if (hc.top1Pct >= 25) flags.push({ level: 'medium', text: `Single largest token account holds ${hc.top1Pct.toFixed(2)}% of supply (top 10: ${hc.top10Pct.toFixed(2)}%). It may be a pool/vault account.` });
  } else if (sample === false && hc?.status === 'unknown') {
    flags.push({ level: 'low', text: 'Holder concentration unknown in this report — Solana RPC largest-accounts check did not respond (public endpoints often block/rate-limit it). Not treated as distributed; retry later.' });
  }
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
