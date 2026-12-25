import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createServer } from '../index.js';

let srv, base, A, I, dir;
const j = (r) => r.json();
const api = (p, o = {}, tok = A) => fetch(base + p, { ...o, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}`, ...(o.headers || {}) } });

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'));
  const s = createServer({ dataDir: dir, quiet: true });
  srv = s.server; A = s.auth.adminToken; I = s.auth.ingestToken;
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => { srv.closeAllConnections?.(); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('rotas do operador exigem token', async () => {
  assert.equal((await api('/api/agents', {}, 'errado')).status, 401);
  assert.equal((await api('/api/events', { method: 'POST', body: '{}' }, 'errado')).status, 401);
  assert.equal((await fetch(base + '/api/ping')).status, 200);
});

test('modo real começa vazio: nenhum agente ativo inventado', async () => {
  const { agents } = await j(await api('/api/agents'));
  assert.equal(agents.length, 12);
  for (const a of agents.filter((a) => a.id !== 'GUARDIAN')) assert.equal(a.state, 'not_connected');
  const m = await j(await api('/api/metrics'));
  assert.equal(m.revenue, 0); assert.equal(m.leadsFound, 0);
});

test('ingestão valida, normaliza e mascara dados pessoais', async () => {
  const r = await api('/api/events', { method: 'POST', body: JSON.stringify([
    { source: 'scout', target: 'OUTREACH', type: 'lead.found', result: 'Padaria X, contato joao@x.com (31) 99999-1234', data: { email: 'a@b.com', nicho: 'padaria', telefone: '31999991234' }, resources: { tokens_in: 100, cost_usd: 0.002 } },
    { source: 'SCOUT', type: 'INVALIDO' },
  ]) }, I);
  const out = await j(r);
  assert.equal(r.status, 202); assert.equal(out.accepted, 1); assert.equal(out.errors.length, 1);
  const { events } = await j(await api('/api/events?type=lead.*'));
  const e = events.at(-1);
  assert.equal(e.source, 'SCOUT'); assert.equal(e.schema, 'nc.event/1');
  assert.ok(!e.result.includes('joao@x.com')); assert.ok(e.result.includes('[email]')); assert.ok(e.result.includes('[telefone]'));
  assert.equal(e.data.email, '[protegido]'); assert.equal(e.data.telefone, '[protegido]'); assert.equal(e.data.nicho, 'padaria');
});

test('heartbeat torna agente ativo e entrega comandos', async () => {
  const hb = await j(await api('/api/agent/SALES/heartbeat', { method: 'POST', body: JSON.stringify({ status: 'busy', current_task: 'Qualificando lead', model: 'claude-sonnet-5-5', tools: ['whatsapp'] }) }, I));
  assert.equal(hb.ok, true);
  const d = await j(await api('/api/agents/SALES'));
  assert.equal(d.state, 'busy'); assert.equal(d.current_task, 'Qualificando lead'); assert.equal(d.model, 'claude-sonnet-5-5');
  // pause = auto-aprovado; stop = exige aprovação
  const c1 = await j(await api('/api/commands', { method: 'POST', body: JSON.stringify({ target: 'SALES', action: 'pause' }) }));
  assert.equal(c1.command.status, 'queued');
  const c2 = await j(await api('/api/commands', { method: 'POST', body: JSON.stringify({ target: 'SALES', action: 'stop' }) }));
  assert.equal(c2.command.status, 'pending_approval');
  let pull = await j(await api('/api/agent/SALES/commands', {}, I));
  assert.deepEqual(pull.commands.map((c) => c.action), ['pause']);
  await api(`/api/commands/${c2.command.id}/approve`, { method: 'POST', body: '{}' });
  pull = await j(await api('/api/agent/SALES/commands', {}, I));
  assert.deepEqual(pull.commands.map((c) => c.action), ['stop']);
  const ack = await j(await api(`/api/agent/SALES/commands/${c2.command.id}/ack`, { method: 'POST', body: JSON.stringify({ status: 'done' }) }, I));
  assert.equal(ack.ok, true);
});

test('agente pode pedir aprovação (ex: gasto) e ela aparece pendente', async () => {
  await api('/api/events', { method: 'POST', body: JSON.stringify({ source: 'VISION', type: 'approval.requested', result: 'Comprar 50 créditos de imagem', data: { action: 'spend', amount: 25 } }) }, I);
  const { commands } = await j(await api('/api/commands'));
  assert.ok(commands.some((c) => c.target === 'VISION' && c.action === 'spend' && c.status === 'pending_approval'));
});

test('métricas de negócio derivadas só de eventos reais', async () => {
  const ev = (type, extra = {}) => ({ source: 'SALES', type, project_id: 'p1', ...extra });
  await api('/api/events', { method: 'POST', body: JSON.stringify([ev('lead.contacted'), ev('deal.won'), ev('project.started'), ev('site.delivered', { source: 'DELIVERY' }), ev('payment.received', { value: 800 }), ev('cost.incurred', { value: 50 })]) }, I);
  const m = await j(await api('/api/metrics'));
  assert.equal(m.revenue, 800); assert.equal(m.costs, 50); assert.equal(m.profit, 750);
  assert.equal(m.conversionRate, 1); assert.equal(m.sitesDelivered, 1); assert.ok(m.avgProjectMs >= 0);
});

test('CONNECT: credenciais cifradas e nunca devolvidas em claro', async () => {
  const r = await j(await api('/api/connect', { method: 'POST', body: JSON.stringify({ type: 'telegram', name: 'Alertas', secrets: { bot_token: '123456:SUPERSECRETTOKENVALUE' } }) }));
  assert.ok(!JSON.stringify(r).includes('SUPERSECRETTOKENVALUE'));
  const list = await j(await api('/api/connect'));
  assert.ok(!JSON.stringify(list).includes('SUPERSECRETTOKENVALUE'));
  const raw = fs.readFileSync(path.join(dir, 'neural-core.db'));
  assert.ok(!raw.includes(Buffer.from('SUPERSECRETTOKENVALUE')));
  const g = await j(await api('/api/connect', { method: 'POST', body: JSON.stringify({ type: 'github', config: { repo: 'x/y' } }) }));
  assert.equal(g.integration.status, 'awaiting_config');
});

test('webhook universal com token e GitHub com assinatura HMAC', async () => {
  const w = (await j(await api('/api/connect', { method: 'POST', body: JSON.stringify({ type: 'webhook_in', name: 'n8n' }) }))).integration;
  const info = await j(await api(`/api/connect/${w.id}/inbound`));
  assert.equal((await fetch(base + info.path, { method: 'POST', body: JSON.stringify({ source: 'DEVELOPER', type: 'task.started' }) })).status, 401);
  const ok = await fetch(base + info.path + '?token=' + info.hook_token, { method: 'POST', body: JSON.stringify({ source: 'DEVELOPER', type: 'task.started', result: 'Landing padaria' }) });
  assert.equal(ok.status, 202);
  const g = (await j(await api('/api/connect', { method: 'POST', body: JSON.stringify({ type: 'github', config: { repo: 'a/b' }, secrets: { token: 'x', webhook_secret: 'segredo' } }) }))).integration;
  const body = JSON.stringify({ ref: 'refs/heads/main', commits: [{}, {}], repository: { full_name: 'a/b' } });
  const bad = await fetch(base + `/api/hooks/${g.id}`, { method: 'POST', body, headers: { 'x-github-event': 'push', 'x-hub-signature-256': 'sha256=00' } });
  assert.equal(bad.status, 401);
  const sig = 'sha256=' + crypto.createHmac('sha256', 'segredo').update(body).digest('hex');
  const good = await fetch(base + `/api/hooks/${g.id}`, { method: 'POST', body, headers: { 'x-github-event': 'push', 'x-hub-signature-256': sig } });
  assert.equal(good.status, 202);
  const { events } = await j(await api('/api/events?type=repo.push'));
  assert.equal(events.at(-1).result, '2 commit(s) em a/b@main');
});

test('SSE transmite eventos em tempo real', async () => {
  const ctrl = new AbortController();
  const res = await fetch(base + '/api/stream?token=' + A, { signal: ctrl.signal });
  const reader = res.body.getReader();
  await api('/api/events', { method: 'POST', body: JSON.stringify({ source: 'REVIEWER', target: 'REFINER', type: 'message', result: 'SSE-CHECK' }) }, I);
  let buf = '';
  const t0 = Date.now();
  while (!buf.includes('SSE-CHECK') && Date.now() - t0 < 3000) buf += new TextDecoder().decode((await reader.read()).value);
  ctrl.abort();
  assert.ok(buf.includes('SSE-CHECK'));
});

test('path traversal bloqueado e diagnóstico gerado', async () => {
  const r = await fetch(base + '/..%2f..%2fetc/passwd');
  assert.ok(!(await r.text()).includes('root:'));
  const d = await j(await api('/api/diagnostics'));
  assert.ok(Array.isArray(d.items) && d.items.length > 0);
});
