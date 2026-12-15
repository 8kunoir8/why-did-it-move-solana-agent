import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidMint, buildReport } from '../lib/analyze.js';
import { SAMPLE } from '../lib/sources.js';

test('mint validation', () => {
  assert.equal(isValidMint('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'), true);
  assert.equal(isValidMint('not a mint!'), false);
  assert.equal(isValidMint(''), false);
});
test('sample report is labelled and scored', () => {
  const r = buildReport({ ...SAMPLE, fetchedAt: new Date().toISOString() });
  assert.equal(r.sample, true);
  assert.ok(r.diligenceScore >= 0 && r.diligenceScore <= 100);
  assert.ok(r.drivers.length >= 3);
  assert.ok(r.riskFlags.length >= 1);
});
test('authority risks are high flags', () => {
  const r = buildReport({ liquidityUsd: 500000, volume24h: 10000, priceChange24h: 1, mintAuthority: 'SomeAuthority111111111111111111111111111', freezeAuthority: 'Freeze1111111111111111111111111111111111', poolCount: 5 });
  assert.equal(r.riskFlags.filter((f) => f.level === 'high').length, 2);
  assert.ok(r.diligenceScore <= 40);
});
import { RISK_SAMPLE } from '../lib/sources.js';
test('risk sample flags high risks and low score', () => {
  const r = buildReport({ ...RISK_SAMPLE, fetchedAt: new Date().toISOString() });
  assert.equal(r.sample, true);
  assert.ok(r.riskFlags.filter((f) => f.level === 'high').length >= 3);
  assert.ok(r.diligenceScore < 30);
  assert.ok(r.ohlcvCloses.length >= 2);
});
test('live report with unavailable Solana RPC is flagged, not scored clean', () => {
  const r = buildReport({ sample: false, chainKnown: false, liquidityUsd: 500000, volume24h: 10000, priceChange24h: 1, poolCount: 5 });
  assert.ok(r.riskFlags.some((f) => /Solana RPC checks unavailable/.test(f.text)));
  assert.ok(r.diligenceScore < 100);
});

import { holderConcentration } from '../lib/analyze.js';
test('holder concentration math is aggregate-only and exact', () => {
  // supply 1000; amounts unsorted: top1=400 (40%), top5=400+200+100+50+50=800 (80%), top10=1000 (100%)
  const c = holderConcentration(['50', '400', '50', '200', '100', '50', '50', '50', '25', '25'], '1000');
  assert.equal(c.status, 'known');
  assert.equal(c.top1Pct, 40);
  assert.equal(c.top5Pct, 80);
  assert.equal(c.top10Pct, 100);
  assert.equal(c.accountsReturned, 10);
  assert.ok(!('address' in c) && !JSON.stringify(c).match(/[1-9A-HJ-NP-Za-km-z]{32,44}/));
});
test('holder concentration unknown on missing/invalid data, never fabricated', () => {
  assert.equal(holderConcentration(null, '1000'), null);
  assert.equal(holderConcentration([], '1000'), null);
  assert.equal(holderConcentration(['10'], '0'), null);
  assert.equal(holderConcentration(['10'], null), null);
  assert.equal(holderConcentration(['not-a-number'], '1000'), null);
  const r = buildReport({ sample: false, chainKnown: true, liquidityUsd: 500000, volume24h: 10000, priceChange24h: 1, poolCount: 5,
    holderConcentration: { status: 'unknown', top1Pct: null, top5Pct: null, top10Pct: null } });
  assert.ok(r.riskFlags.some((f) => /Holder concentration unknown/.test(f.text)));
  assert.ok(!r.riskFlags.some((f) => /distributed/i.test(f.text) && !/Not treated as distributed/.test(f.text)));
});
test('very high concentration is a high flag; samples carry concentration', () => {
  const r = buildReport({ sample: false, chainKnown: true, liquidityUsd: 500000, volume24h: 10000, priceChange24h: 1, poolCount: 5,
    holderConcentration: { status: 'known', top1Pct: 38, top5Pct: 71, top10Pct: 88 } });
  assert.ok(r.riskFlags.some((f) => f.level === 'high' && /holder concentration/i.test(f.text)));
  const s = buildReport({ ...SAMPLE, fetchedAt: new Date().toISOString() });
  assert.equal(s.holderConcentration.status, 'known');
  const risk = buildReport({ ...RISK_SAMPLE, fetchedAt: new Date().toISOString() });
  assert.ok(risk.holderConcentration.top10Pct >= 80);
});

import { holderConcentrationFromPcts } from '../lib/analyze.js';
test('labelled pct fallback aggregates and rejects bad data', () => {
  const c = holderConcentrationFromPcts([2.5, 24.78, 24.52, 2.95, 1.36], 'test fallback');
  assert.equal(c.top1Pct, 24.78);
  assert.equal(c.top5Pct, 56.11);
  assert.match(c.note, /test fallback/);
  assert.equal(holderConcentrationFromPcts([], 'x'), null);
  assert.equal(holderConcentrationFromPcts([60, 60], 'x'), null);
  assert.equal(holderConcentrationFromPcts(['nope'], 'x'), null);
});
