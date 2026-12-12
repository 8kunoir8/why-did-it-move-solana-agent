import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isValidMint } from './lib/analyze.js';
import { analyzeMint, trending, hasKey } from './lib/sources.js';

const root = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml' };
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

export async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/health') return json(res, 200, { ok: true, coingeckoKeyConfigured: hasKey(), time: new Date().toISOString() });
    if (url.pathname === '/api/trending') return json(res, 200, await trending());
    if (url.pathname === '/api/analyze') {
      const mint = (url.searchParams.get('mint') || '').trim();
      const sp = url.searchParams.get('sample'); const sample = sp === 'risk' ? 'risk' : sp === '1';
      if (!sample && !isValidMint(mint)) return json(res, 400, { error: 'Paste a valid Solana token mint address (base58, 32–44 chars), or use Sample mode.' });
      return json(res, 200, await analyzeMint(mint, { sample }));
    }
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (file.includes('..')) return json(res, 400, { error: 'bad path' });
    const body = await readFile(join(root, file));
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' }); res.end(body);
  } catch (e) {
    if (url.pathname.startsWith('/api/')) return json(res, 502, { error: e.message });
    res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found');
  }
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const port = process.env.PORT || 4173;
  createServer(handler).listen(port, () => console.log(`Why Did It Move? http://localhost:${port}  CoinGecko key: ${hasKey() ? 'configured' : 'not set (GeckoTerminal fallback + sample mode)'}`));
}
export default handler;
