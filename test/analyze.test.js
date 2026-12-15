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
