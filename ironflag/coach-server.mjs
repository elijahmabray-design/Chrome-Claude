#!/usr/bin/env node
// Chess Coach server for Iron Flag (optional).
//
// Keeps your Claude API key on Iron Flag instead of on your phone. The app's Claude SDK points
// its base URL here; this server checks the app's access token, swaps in the real API key, and
// streams the request through to the Claude API unchanged.
//
//   ANTHROPIC_API_KEY=sk-ant-...  COACH_TOKEN=some-long-secret  node coach-server.mjs
//
// Env:
//   ANTHROPIC_API_KEY  required  your Claude API key
//   COACH_TOKEN        required  shared secret; enter the same value as "Iron Flag access token" in the app
//   PORT               optional  default 8787
//   HOST               optional  default 0.0.0.0
// Node 18+; no npm install needed.
import http from 'node:http';
import { Readable } from 'node:stream';
import { timingSafeEqual } from 'node:crypto';

const KEY = process.env.ANTHROPIC_API_KEY;
const TOKEN = process.env.COACH_TOKEN;
const PORT = +(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const UPSTREAM = 'https://api.anthropic.com';
// Only the Messages endpoint the app uses is forwarded.
const ALLOWED = new Set(['/v1/messages']);

if (!KEY || !TOKEN) {
  console.error('Set ANTHROPIC_API_KEY and COACH_TOKEN.');
  process.exit(1);
}

const tokenOk = (t) => {
  const a = Buffer.from(String(t || ''));
  const b = Buffer.from(TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
};

function cors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || '*');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('Vary', 'Origin');
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204).end();
    return;
  }
  const url = new URL(req.url, 'http://x');
  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    return;
  }
  if (req.method !== 'POST' || !ALLOWED.has(url.pathname)) {
    res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not found"}');
    return;
  }
  const presented = req.headers['x-api-key'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!tokenOk(presented)) {
    res.writeHead(401, { 'content-type': 'application/json' })
      .end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'Bad coach token' } }));
    return;
  }

  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);

  const headers = { 'content-type': 'application/json', 'x-api-key': KEY };
  for (const h of ['anthropic-version', 'anthropic-beta', 'accept']) {
    if (req.headers[h]) headers[h] = req.headers[h];
  }
  const ac = new AbortController();
  res.on('close', () => ac.abort());
  try {
    const up = await fetch(UPSTREAM + url.pathname + url.search, { method: 'POST', headers, body, signal: ac.signal });
    const out = {};
    for (const [k, v] of up.headers) {
      if (['content-type', 'request-id', 'retry-after', 'anthropic-ratelimit-requests-remaining'].includes(k)) out[k] = v;
    }
    res.writeHead(up.status, out);
    if (up.body) Readable.fromWeb(up.body).pipe(res);
    else res.end();
    console.log(new Date().toISOString(), up.status, url.pathname);
  } catch (e) {
    if (ac.signal.aborted) return;
    console.error('upstream error', e);
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'Coach server could not reach Claude' } }));
  }
});

server.listen(PORT, HOST, () => console.log(`Chess Coach server on http://${HOST}:${PORT}`));
