const $=s=>document.querySelector(s);
const fmt$=v=>v==null?'—':'$'+Number(v).toLocaleString(undefined,{maximumFractionDigits:v<1?6:2});
const fmtPct=v=>v==null?'—':`<span class="${v>=0?'up':'down'}">${v>=0?'+':''}${Number(v).toFixed(2)}%</span>`;
const esc=s=>String(s??'—').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function sparkline(closes){ if(!closes||closes.length<2) return '';
  const w=640,h=120,min=Math.min(...closes),max=Math.max(...closes),rng=(max-min)||1;
  const pts=closes.map((v,i)=>`${(i/(closes.length-1)*w).toFixed(1)},${(h-8-((v-min)/rng)*(h-16)).toFixed(1)}`).join(' ');
  const up=closes[closes.length-1]>=closes[0];
  return `<div class="spark"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="24h hourly close sparkline"><polyline fill="none" stroke="${up?'#14f195':'#ff5c7a'}" stroke-width="3" points="${pts}"/></svg><p class="muted">Top-pool hourly closes, last ${closes.length}h · low ${fmt$(min)} · high ${fmt$(max)} · Data by CoinGecko</p></div>`; }
function concHtml(d){ const c=d.holderConcentration;
  if(!c||c.status!=='known') return `<section class="card"><h2>Holder concentration</h2><p><b>Unknown</b> — Solana RPC largest-accounts check did not respond for this report (public endpoints often block/rate-limit it). This is not evidence the supply is widely distributed. Retry later.</p></section>`;
  const bar=(label,v)=>`<div class="stat"><span>${label}</span><strong>${Number(v).toFixed(2)}%</strong></div>`;
  return `<section class="card"><h2>Holder concentration</h2><div class="stats">${bar('Top 1 account',c.top1Pct)}${bar('Top 5 accounts',c.top5Pct)}${bar('Top 10 accounts',c.top10Pct)}</div><p class="muted">${esc(c.note||'Share of total supply held by the largest token accounts. Aggregates only — individual wallets are not shown.')}</p></section>`; }
async function analyze(mint,sample=false){
  $('#status').textContent=sample?'Loading labelled sample data (not live)…':'Fetching CoinGecko onchain data + Solana RPC…';
  try{
    const r=await fetch(`/api/analyze?sample=${sample==='risk'?'risk':sample?1:0}&mint=${encodeURIComponent(mint||'')}`);
    const d=await r.json(); if(!r.ok) throw new Error(d.error||r.status);
    $('#status').textContent=`Fetched ${new Date(d.fetchedAt).toLocaleString()} · ${d.source}`;
    const el=$('#report'); el.hidden=false;
    el.innerHTML=`<section class="card"><p class="eyebrow">${d.sample?'SAMPLE DATA — NOT LIVE':'LIVE REPORT'}</p>
    <h2>${esc(d.name||d.symbol||'Solana token')} ${d.symbol?`(${esc(d.symbol)})`:''}</h2><code>${esc(d.mint)}</code>
    <div class="stats" style="margin-top:18px">
      <div class="stat"><span>Price</span><strong>${fmt$(d.priceUsd)}</strong></div>
      <div class="stat"><span>1h / 6h / 24h</span><strong>${fmtPct(d.priceChange1h)} · ${fmtPct(d.priceChange6h)} · ${fmtPct(d.priceChange24h)}</strong></div>
      <div class="stat"><span>24h volume</span><strong>${fmt$(d.volume24h)}</strong></div>
      <div class="stat"><span>Top-pool liquidity</span><strong>${fmt$(d.liquidityUsd)}</strong></div>
      <div class="stat"><span>Market cap / FDV</span><strong>${fmt$(d.marketCap)} / ${fmt$(d.fdv)}</strong></div>
      <div class="stat"><span>Diligence score</span><strong class="score">${d.diligenceScore}</strong>${esc(d.verdict)}</div>
    </div>${sparkline(d.ohlcvCloses)}</section>
    <section class="card"><h2>What likely drove it</h2>${d.drivers.map(x=>`<div class="flag low"><b>${esc(x.title)}</b><br>${esc(x.evidence)}</div>`).join('')}</section>
    ${concHtml(d)}
    <section class="card"><h2>Risk flags</h2>${d.riskFlags.map(x=>`<div class="flag ${esc(x.level)}"><b>${esc(x.level.toUpperCase())}</b> — ${esc(x.text)}</div>`).join('')}
    <h3>Solana onchain checks</h3><p>Supply: <b>${esc(d.supply)}</b> · Decimals: <b>${esc(d.decimals)}</b> · Slot: <b>${esc(d.slot)}</b><br>
    Mint authority: <code>${esc(d.mintAuthority||(d.chainKnown===false?'unknown — Solana RPC did not respond, retry':'none (renounced / not set)'))}</code><br>Freeze authority: <code>${esc(d.freezeAuthority||(d.chainKnown===false?'unknown — Solana RPC did not respond, retry':'none (renounced / not set)'))}</code><br>
    Top pool: <b>${esc(d.poolName)}</b> <code>${esc(d.poolAddress)}</code> · Indexed pools returned: <b>${esc(d.poolCount)}</b> · 24h txns: <b>${esc(d.txns24h?.toLocaleString?.()??d.txns24h)}</b></p>
    <p class="muted">Attribution: market data by CoinGecko. Timestamps above are fetch time; pool changes are as reported by the API at fetch time.</p></section>`;
    el.scrollIntoView({behavior:'smooth'});
  }catch(e){ $('#status').textContent='Error: '+e.message; }
}
$('#go').onclick=()=>analyze($('#mint').value.trim());
$('#sample').onclick=()=>analyze('',true);
$('#riskSample').onclick=()=>analyze('','risk');
document.querySelectorAll('[data-mint]').forEach(b=>b.onclick=()=>{$('#mint').value=b.dataset.mint;analyze(b.dataset.mint);});
fetch('/api/trending').then(r=>r.json()).then(d=>{
  $('#trendSource').textContent=d.source+(d.fetchedAt?` · fetched ${new Date(d.fetchedAt).toLocaleString()}`:'')+' · click a pool to analyze its base token · Data by CoinGecko';
  $('#trending').innerHTML=d.pools.map(p=>`<button class="pool" data-base="${esc(p.baseMint)}"><b>${esc(p.name)}</b>${fmt$(p.priceUsd)} · 24h ${fmtPct(p.change24h)}<br><span class="muted">Vol ${fmt$(p.volume24h)} · Liq ${fmt$(p.liquidityUsd)}</span></button>`).join('');
  document.querySelectorAll('[data-base]').forEach(b=>b.onclick=()=>{$('#mint').value=b.dataset.base;analyze(b.dataset.base);});
}).catch(e=>{$('#trendSource').textContent='Trending unavailable: '+e.message;});
const q=new URLSearchParams(location.search);
if(q.get('sample')==='risk') analyze('','risk');
else if(q.get('sample')==='1') analyze('',true);
else if(q.get('mint')){ $('#mint').value=q.get('mint'); analyze(q.get('mint')); }
