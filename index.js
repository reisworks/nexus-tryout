// NEURAL CORE — servidor (Node >= 22.13, zero dependências).
// API REST + Server-Sent Events + webhooks + SQLite + cofre de credenciais + watchdog.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './lib/db.js';
import { createVault, loadOrCreateSecrets, safeEqual } from './lib/vault.js';
import { createCore } from './lib/core.js';
import { parseInbound, CATALOG } from './lib/integrations.js';
import { KNOWN_TYPES, SCHEMA } from './lib/events.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createServer({ dataDir = process.env.NC_DATA_DIR || path.join(__dirname, 'data'), staticDir = path.join(__dirname, '..', 'client', 'dist'), quiet = false } = {}) {
  const log = quiet ? () => {} : (...a) => console.log(new Date().toISOString(), ...a);
  const agents = JSON.parse(fs.readFileSync(path.join(__dirname, 'config', 'agents.json'), 'utf8')).agents;
  const policy = JSON.parse(fs.readFileSync(path.join(__dirname, 'config', 'policy.json'), 'utf8'));
  const db = openDb(dataDir);
  const vault = createVault(dataDir);
  const auth = loadOrCreateSecrets(dataDir);
  const core = createCore({ db, vault, agents, policy, log });

  // Limite simples por IP (protege a ingestão contra abuso).
  const buckets = new Map();
  const rateOk = (ip, max = 600) => {
    const b = buckets.get(ip) || { n: 0, t: Date.now() };
    if (Date.now() - b.t > 60e3) { b.n = 0; b.t = Date.now(); }
    b.n++; buckets.set(ip, b); return b.n <= max;
  };

  const SEC_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; connect-src 'self'; img-src 'self' data: blob:",
  };
  const send = (res, code, body, headers = {}) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC_HEADERS, ...headers });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  const readBody = (req, limit = 512 * 1024) => new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(Object.assign(new Error('corpo muito grande'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
  const json = async (req) => { const raw = await readBody(req); try { return raw ? JSON.parse(raw) : {}; } catch { throw Object.assign(new Error('JSON inválido'), { code: 400 }); } };
  const bearer = (req, url) => (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || url.searchParams.get('token') || '';
  const isAdmin = (req, url) => safeEqual(bearer(req, url), auth.adminToken);
  const isIngest = (req, url) => safeEqual(bearer(req, url), auth.ingestToken) || isAdmin(req, url);

  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
  function serveStatic(req, res, url) {
    if (!fs.existsSync(staticDir)) return send(res, 404, { error: 'Frontend não compilado. Rode: npm run build (na raiz).' });
    let p = path.normalize(path.join(staticDir, decodeURIComponent(url.pathname)));
    if (!p.startsWith(staticDir)) return send(res, 403, { error: 'proibido' });
    if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(staticDir, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream', 'Cache-Control': p.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache', ...SEC_HEADERS });
    fs.createReadStream(p).pipe(res);
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname; const m = req.method;
    const ip = req.socket.remoteAddress;
    if (!p.startsWith('/api/')) return serveStatic(req, res, url);
    if (!rateOk(ip)) return send(res, 429, { error: 'muitas requisições' });

    // ---------- públicos ----------
    if (p === '/api/ping') return send(res, 200, { ok: true, name: 'NEURAL CORE', schema: SCHEMA, time: new Date().toISOString() });
    if (p === '/api/schema') return send(res, 200, { schema: SCHEMA, types: KNOWN_TYPES, agents: agents.map((a) => a.id) });

    // ---------- webhooks de entrada (autenticados pela própria integração) ----------
    let mm;
    if ((mm = p.match(/^\/api\/hooks\/([\w-]+)$/))) {
      const row = core.getIntegrationRow(mm[1]);
      if (!row || !row.enabled) return send(res, 404, { error: 'integração não encontrada ou desativada' });
      const secrets = vault.decrypt(row.secrets);
      if (m === 'GET' && row.type === 'whatsapp_cloud') { // verificação do webhook da Meta
        if (url.searchParams.get('hub.mode') === 'subscribe' && safeEqual(url.searchParams.get('hub.verify_token'), secrets.verify_token)) {
          res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(url.searchParams.get('hub.challenge') || '');
        }
        return send(res, 403, { error: 'verify token inválido' });
      }
      if (m !== 'POST') return send(res, 405, { error: 'use POST' });
      const raw = await readBody(req);
      const out = parseInbound(row, secrets, req, raw);
      if (out.error) { log('hook rejeitado', row.id, out.error); return send(res, out.status || 400, { error: out.error }); }
      const results = out.events.map((e) => core.ingest(e, { defaultSource: 'WEBHOOK' }));
      return send(res, 202, { accepted: results.filter((r) => r.event && !r.duplicate).length, rejected: results.filter((r) => r.error).map((r) => r.error) });
    }

    // ---------- agentes (token de ingestão) ----------
    if (p === '/api/events' && m === 'POST') {
      if (!isIngest(req, url)) return send(res, 401, { error: 'token de ingestão inválido' });
      const body = await json(req);
      const list = Array.isArray(body) ? body.slice(0, 500) : [body];
      const results = list.map((e) => core.ingest(e));
      const errors = results.map((r, i) => r.error ? { index: i, error: r.error } : null).filter(Boolean);
      return send(res, errors.length === list.length ? 400 : 202, { accepted: results.filter((r) => r.event).length, ids: results.map((r) => r.event?.id ?? null), errors });
    }
    if ((mm = p.match(/^\/api\/agent\/([\w.-]+)\/heartbeat$/)) && m === 'POST') {
      if (!isIngest(req, url)) return send(res, 401, { error: 'token de ingestão inválido' });
      const body = await json(req);
      const r = core.ingest({ ...body, source: mm[1], type: 'heartbeat', data: body.data ?? body });
      if (r.error) return send(res, 400, r);
      return send(res, 200, { ok: true, commands: core.agentPull(mm[1]) });
    }
    if ((mm = p.match(/^\/api\/agent\/([\w.-]+)\/commands$/)) && m === 'GET') {
      if (!isIngest(req, url)) return send(res, 401, { error: 'token de ingestão inválido' });
      return send(res, 200, { commands: core.agentPull(mm[1]) });
    }
    if ((mm = p.match(/^\/api\/agent\/([\w.-]+)\/commands\/([\w-]+)\/ack$/)) && m === 'POST') {
      if (!isIngest(req, url)) return send(res, 401, { error: 'token de ingestão inválido' });
      const b = await json(req);
      return send(res, 200, core.agentAck(mm[2], mm[1], b.status, b.result));
    }

    // ---------- operador (token admin) ----------
    if (!isAdmin(req, url)) return send(res, 401, { error: 'não autorizado' });

    if (p === '/api/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      const write = (kind, data) => res.write(`event: ${kind}\ndata: ${JSON.stringify(data)}\n\n`);
      write('hello', { time: new Date().toISOString(), agents: core.agentsView() });
      const unsub = core.subscribe(write);
      const snap = setInterval(() => write('agents', core.agentsView()), 5000);
      const ping = setInterval(() => res.write(': ping\n\n'), 20000);
      req.on('close', () => { unsub(); clearInterval(snap); clearInterval(ping); });
      return;
    }
    if (p === '/api/session') return send(res, 200, { ok: true, ingestToken: auth.ingestToken, policy, agents });
    if (p === '/api/events' && m === 'GET') return send(res, 200, { events: core.listEvents({ since: url.searchParams.get('since'), limit: url.searchParams.get('limit'), source: url.searchParams.get('source'), type: url.searchParams.get('type'), before: url.searchParams.get('before') }) });
    if (p === '/api/agents') return send(res, 200, { agents: core.agentsView() });
    if ((mm = p.match(/^\/api\/agents\/([\w.-]+)$/))) { const d = core.agentDetail(mm[1].toUpperCase()); return d ? send(res, 200, d) : send(res, 404, { error: 'agente não encontrado' }); }
    if (p === '/api/metrics') return send(res, 200, core.metrics(Math.min(Number(url.searchParams.get('days')) || 30, 365)));
    if (p === '/api/health') return send(res, 200, core.health());
    if (p === '/api/diagnostics') return send(res, 200, { items: core.diagnostics() });
    if (p === '/api/commands' && m === 'GET') return send(res, 200, { commands: core.listCommands() });
    if (p === '/api/commands' && m === 'POST') { const r = core.issueCommand({ ...(await json(req)), origin: 'OPERATOR' }); return send(res, r.error ? 400 : 201, r); }
    if ((mm = p.match(/^\/api\/commands\/([\w-]+)\/(approve|reject)$/)) && m === 'POST') { const b = await json(req); const r = core.decide(mm[1], mm[2] === 'approve', b.note); return send(res, r.error ? 400 : 200, r); }
    if (p === '/api/connect/catalog') return send(res, 200, { catalog: core.catalog() });
    if (p === '/api/connect' && m === 'GET') return send(res, 200, { integrations: core.listIntegrations() });
    if (p === '/api/connect' && m === 'POST') { const r = core.saveIntegration(await json(req)); return send(res, r.error ? 400 : 201, r); }
    if ((mm = p.match(/^\/api\/connect\/([\w-]+)$/))) {
      if (m === 'PUT') { const b = await json(req); const row = core.getIntegrationRow(mm[1]); if (!row) return send(res, 404, { error: 'não encontrado' }); const r = core.saveIntegration({ ...b, id: mm[1], type: row.type }); return send(res, r.error ? 400 : 200, r); }
      if (m === 'DELETE') return send(res, 200, core.deleteIntegration(mm[1]));
    }
    if ((mm = p.match(/^\/api\/connect\/([\w-]+)\/(test|enable|disable|inbound)$/))) {
      if (mm[2] === 'test') return send(res, 200, await core.testIntegration(mm[1]));
      if (mm[2] === 'inbound') { const i = core.inboundInfo(mm[1]); return i ? send(res, 200, i) : send(res, 404, { error: 'não encontrado' }); }
      return send(res, 200, core.toggleIntegration(mm[1], mm[2] === 'enable'));
    }
    return send(res, 404, { error: 'rota não encontrada' });
  }

  const server = http.createServer((req, res) => {
    route(req, res).catch((e) => { log('erro', e.message); if (!res.headersSent) send(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: e.code ? e.message : 'erro interno' }); });
  });
  const timer = setInterval(() => core.watch().catch((e) => log('watch', e.message)), 15000);
  server.on('close', () => { clearInterval(timer); db.close(); });
  return { server, core, auth, catalog: CATALOG };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 7777);
  const host = process.env.HOST || '127.0.0.1';
  const { server, auth } = createServer();
  server.listen(port, host, () => {
    console.log(`\n  ◉ NEURAL CORE online → http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
    console.log(`  ◉ Token do operador (cole na tela de acesso): ${auth.adminToken}`);
    console.log(`  ◉ Token de ingestão dos agentes: ${auth.ingestToken}`);
    console.log(`  ◉ Tokens salvos em ${process.env.NC_DATA_DIR || 'server/data'}/auth.json (não compartilhe).\n`);
  });
}
