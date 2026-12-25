// Núcleo: ingestão de eventos, estado dos agentes, comandos/aprovações, métricas, saúde e diagnósticos.
// Tudo é derivado de eventos reais gravados no SQLite — nada é inventado.
import crypto from 'node:crypto';
import { normalizeEvent } from './events.js';
import { CATALOG, EXT_SOURCE, missingFields, pollN8n } from './integrations.js';
import { mask } from './vault.js';

const now = () => new Date().toISOString();
const ago = (ms) => new Date(Date.now() - ms).toISOString();

export function createCore({ db, vault, agents, policy, log = console.log }) {
  const listeners = new Set();
  const agentIds = new Set(agents.map((a) => a.id));
  const pollState = new Map();
  const runtime = { startedAt: now(), ingested: 0, rejected: 0, lastWatch: null };

  const insertEv = db.prepare('INSERT OR IGNORE INTO events (id, ts, source, target, type, status, duration_ms, project_id, value, json) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const upsertAgent = db.prepare(`INSERT INTO agents_state (id, last_seen, state, json) VALUES (?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET last_seen=excluded.last_seen, state=excluded.state, json=excluded.json`);
  const getAgent = db.prepare('SELECT * FROM agents_state WHERE id = ?');

  function broadcast(kind, payload) { for (const fn of listeners) fn(kind, payload); }

  // ---------- EVENTOS ----------
  function ingest(input, opts = {}) {
    const { event, error } = normalizeEvent(input, opts);
    if (error) { runtime.rejected++; return { error }; }
    const r = insertEv.run(event.id, event.ts, event.source, event.target, event.type, event.status, event.duration_ms, event.project_id, event.value, JSON.stringify(event));
    if (r.changes === 0) return { event, duplicate: true };
    runtime.ingested++;
    if (agentIds.has(event.source)) touchAgent(event);
    if (event.type === 'approval.requested') createApproval(event);
    broadcast('event', event);
    return { event };
  }

  function touchAgent(ev) {
    const row = getAgent.get(ev.source);
    const prev = row ? JSON.parse(row.json) : {};
    const d = ev.data || {};
    const next = { ...prev, inactive: false };
    if (ev.type === 'heartbeat') {
      Object.assign(next, {
        status: ['busy', 'idle', 'paused', 'error'].includes(d.status) ? d.status : 'idle',
        current_task: d.current_task ?? null,
        next_actions: Array.isArray(d.next_actions) ? d.next_actions.slice(0, 10) : prev.next_actions ?? [],
        tools: Array.isArray(d.tools) ? d.tools.slice(0, 30) : prev.tools ?? [],
        model: ev.model ?? d.model ?? prev.model ?? null,
        cpu: typeof d.cpu === 'number' ? d.cpu : null,
        mem_mb: typeof d.mem_mb === 'number' ? d.mem_mb : null,
        queue: typeof d.queue === 'number' ? d.queue : null,
        version: d.version ?? prev.version ?? null,
      });
    } else {
      if (ev.type === 'task.started') { next.current_task = ev.result || ev.data?.task || 'tarefa'; next.status = 'busy'; }
      if (ev.type === 'task.completed' || ev.type === 'task.failed') { next.status = ev.type === 'task.failed' ? 'error' : 'idle'; next.current_task = null; }
      if (ev.model) next.model = ev.model;
    }
    if (prev.inactive) ingest({ source: 'GUARDIAN', target: ev.source, type: 'agent.recovered', result: `${ev.source} voltou a responder`, data: { origin: 'watchdog' } });
    upsertAgent.run(ev.source, ev.ts, next.status ?? 'idle', JSON.stringify(next));
  }

  function listEvents({ since, limit = 200, source, type, before, noHeartbeat } = {}) {
    const where = []; const args = [];
    if (noHeartbeat) where.push("type != 'heartbeat'");
    if (since) { where.push('ts > ?'); args.push(since); }
    if (before) { where.push('seq < ?'); args.push(Number(before)); }
    if (source) { where.push('(source = ? OR target = ?)'); args.push(source, source); }
    if (type) { where.push('type LIKE ?'); args.push(type.replace(/\*/g, '%')); }
    const sql = `SELECT seq, json FROM events ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY seq DESC LIMIT ?`;
    args.push(Math.min(Number(limit) || 200, 1000));
    return db.prepare(sql).all(...args).map((r) => ({ ...JSON.parse(r.json), seq: r.seq })).reverse();
  }

  // ---------- AGENTES ----------
  function agentsView() {
    const since24 = ago(864e5), since1h = ago(36e5);
    const stats = new Map(db.prepare(`SELECT source, COUNT(*) n, SUM(status='error') errs, AVG(duration_ms) avgdur FROM events WHERE ts > ? GROUP BY source`).all(since24).map((r) => [r.source, r]));
    const sent = new Map(db.prepare(`SELECT source, target, COUNT(*) n FROM events WHERE ts > ? AND target IS NOT NULL GROUP BY source, target`).all(since1h).map((r) => [`${r.source}>${r.target}`, r.n]));
    const res = new Map(db.prepare(`SELECT source, json FROM events WHERE ts > ? AND json LIKE '%"resources":{"%'`).all(since24).reduce((m, r) => {
      const e = JSON.parse(r.json); const a = m.get(r.source) || { tokens: 0, cost_usd: 0, api_calls: 0 };
      a.tokens += (e.resources.tokens_in || 0) + (e.resources.tokens_out || 0); a.cost_usd += e.resources.cost_usd || 0; a.api_calls += e.resources.api_calls || 0;
      return m.set(r.source, a);
    }, new Map()));
    const limitMs = policy.agentInactiveAfterSec * 1000;
    return agents.map((a) => {
      const row = getAgent.get(a.id);
      const st = row ? JSON.parse(row.json) : null;
      let state = 'not_connected';
      if (row) state = Date.now() - new Date(row.last_seen).getTime() > limitMs ? 'offline' : (st.status || 'idle');
      if (a.id === 'GUARDIAN') state = 'busy';
      const s = stats.get(a.id) || { n: 0, errs: 0, avgdur: null };
      const peers = [];
      for (const [k, n] of sent) { const [src, dst] = k.split('>'); if (src === a.id) peers.push({ id: dst, dir: 'out', n }); if (dst === a.id) peers.push({ id: src, dir: 'in', n }); }
      return {
        ...a, state, last_seen: a.id === 'GUARDIAN' ? now() : row?.last_seen ?? null,
        current_task: a.id === 'GUARDIAN' ? 'Vigiando agentes e integrações' : st?.current_task ?? null,
        next_actions: a.id === 'GUARDIAN' ? ['Próxima varredura em ≤15s'] : st?.next_actions ?? [],
        tools: a.id === 'GUARDIAN' ? ['watchdog', 'retry/backoff', 'diagnostics'] : st?.tools ?? [],
        model: st?.model ?? null, cpu: st?.cpu ?? null, mem_mb: st?.mem_mb ?? null, queue: st?.queue ?? null,
        kpi: { events24h: s.n, errors24h: s.errs || 0, errorRate: s.n ? (s.errs || 0) / s.n : 0, avgDurationMs: s.avgdur, ...(res.get(a.id) || { tokens: 0, cost_usd: 0, api_calls: 0 }) },
        peers,
      };
    });
  }

  function agentDetail(id) {
    const a = agentsView().find((x) => x.id === id);
    if (!a) return null;
    return {
      ...a,
      history: listEvents({ source: id, limit: 40, noHeartbeat: true }),
      errors: listEvents({ source: id, limit: 300 }).filter((e) => e.status === 'error' && e.source === id).slice(-10),
      commands: db.prepare('SELECT * FROM commands WHERE target = ? ORDER BY ts DESC LIMIT 15').all(id),
    };
  }

  // ---------- COMANDOS E APROVAÇÕES ----------
  const insCmd = db.prepare('INSERT INTO commands (id, ts, target, action, params, status, requires_approval, reason, origin, updated) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const ACTION_RE = /^[a-z][a-z0-9_]{0,40}$/;

  function issueCommand({ target, action, params = {}, reason = '', origin = 'OPERATOR' }) {
    target = String(target || '').toUpperCase();
    if (!agentIds.has(target) && target !== 'ALL') return { error: `agente desconhecido: ${target}` };
    if (!ACTION_RE.test(action || '')) return { error: 'ação inválida' };
    const needs = !policy.autoApprove.includes(action) || policy.requireApproval.includes(action);
    const cmd = { id: crypto.randomUUID(), ts: now(), target, action, params: JSON.stringify(params ?? {}).slice(0, 4000), status: needs ? 'pending_approval' : 'queued', requires_approval: needs ? 1 : 0, reason: String(reason).slice(0, 300), origin, updated: now() };
    insCmd.run(cmd.id, cmd.ts, cmd.target, cmd.action, cmd.params, cmd.status, cmd.requires_approval, cmd.reason, cmd.origin, cmd.updated);
    ingest({ source: origin === 'OPERATOR' ? 'OPERATOR' : origin, target, type: 'command.issued', status: needs ? 'pending' : 'ok', result: `${action}${needs ? ' (aguardando aprovação)' : ''}`, data: { command_id: cmd.id, action } });
    broadcast('command', cmd);
    return { command: cmd };
  }

  function createApproval(ev) {
    const d = ev.data || {};
    const id = crypto.randomUUID();
    insCmd.run(id, now(), ev.source, String(d.action || 'approval').replace(/[^a-z0-9_]/gi, '_').toLowerCase().slice(0, 40), JSON.stringify({ description: ev.result, amount: d.amount ?? null, event_id: ev.id }), 'pending_approval', 1, ev.result ?? '', ev.source, now());
    broadcast('command', { id });
  }

  function decide(id, approve, note = '') {
    const c = db.prepare('SELECT * FROM commands WHERE id = ?').get(id);
    if (!c) return { error: 'não encontrado' };
    if (c.status !== 'pending_approval') return { error: `estado atual: ${c.status}` };
    const status = approve ? 'queued' : 'rejected';
    db.prepare('UPDATE commands SET status = ?, updated = ? WHERE id = ?').run(status, now(), id);
    ingest({ source: 'OPERATOR', target: c.target, type: 'approval.decided', status: approve ? 'ok' : 'error', result: `${c.action}: ${approve ? 'APROVADO' : 'REJEITADO'}${note ? ' — ' + note : ''}`, data: { command_id: id, approved: approve } });
    broadcast('command', { id, status });
    return { ok: true, status };
  }

  function listCommands() { return db.prepare('SELECT * FROM commands ORDER BY ts DESC LIMIT 100').all(); }

  function agentPull(agent) {
    agent = String(agent || '').toUpperCase();
    const rows = db.prepare(`SELECT * FROM commands WHERE (target = ? OR target = 'ALL') AND status = 'queued' ORDER BY ts`).all(agent);
    for (const r of rows) db.prepare(`UPDATE commands SET status = 'delivered', updated = ? WHERE id = ?`).run(now(), r.id);
    return rows.map((r) => ({ id: r.id, action: r.action, params: JSON.parse(r.params || '{}'), reason: r.reason }));
  }

  function agentAck(id, agent, status = 'done', result = '') {
    const c = db.prepare('SELECT * FROM commands WHERE id = ?').get(id);
    if (!c) return { error: 'não encontrado' };
    const st = ['done', 'failed', 'running'].includes(status) ? status : 'done';
    db.prepare('UPDATE commands SET status = ?, updated = ? WHERE id = ?').run(st, now(), id);
    ingest({ source: String(agent).toUpperCase(), target: 'CORE', type: 'command.ack', status: st === 'failed' ? 'error' : 'ok', result: `${c.action}: ${st}${result ? ' — ' + result : ''}`, data: { command_id: id } });
    return { ok: true };
  }

  // ---------- INTEGRAÇÕES (CONNECT) ----------
  function publicIntegration(r) {
    const def = CATALOG[r.type];
    const secrets = vault.decrypt(r.secrets);
    const cfg = JSON.parse(r.config);
    return {
      id: r.id, type: r.type, name: r.name, enabled: !!r.enabled, status: r.enabled ? r.status : 'offline',
      config: cfg, secrets: Object.fromEntries(Object.entries(secrets).map(([k, v]) => [k, mask(v)])),
      last_test: r.last_test, last_error: r.last_error, latency_ms: r.latency_ms, retries: r.retries, next_retry: r.next_retry,
      inbound_path: def?.inbound ? `/api/hooks/${r.id}` : null,
      missing: def ? missingFields(r.type, cfg, secrets) : [],
    };
  }
  const listIntegrations = () => db.prepare('SELECT * FROM integrations ORDER BY created').all().map(publicIntegration);
  const getIntegrationRow = (id) => db.prepare('SELECT * FROM integrations WHERE id = ?').get(id);

  function saveIntegration({ id, type, name, config = {}, secrets = {} }) {
    const def = CATALOG[type];
    if (!def) return { error: 'tipo desconhecido' };
    const allowed = new Set(def.fields.map((f) => f.key));
    const cleanCfg = {}; const newSec = {};
    for (const f of def.fields) {
      if (f.secret) { if (secrets[f.key]) newSec[f.key] = String(secrets[f.key]).slice(0, 4000); }
      else if (config[f.key] != null) cleanCfg[f.key] = String(config[f.key]).slice(0, 2000);
    }
    for (const k of Object.keys(config)) if (!allowed.has(k)) delete config[k];
    const existing = id ? getIntegrationRow(id) : null;
    const merged = { ...(existing ? vault.decrypt(existing.secrets) : {}), ...newSec };
    if (type === 'webhook_in' && !merged.hook_token) merged.hook_token = crypto.randomBytes(18).toString('base64url');
    if (type === 'github' && !merged.webhook_secret) merged.webhook_secret = crypto.randomBytes(18).toString('base64url');
    if (type === 'whatsapp_cloud' && !merged.verify_token) merged.verify_token = crypto.randomBytes(12).toString('base64url');
    const status = missingFields(type, cleanCfg, merged).length ? 'awaiting_config' : 'processing';
    const iid = existing?.id ?? `${type}-${crypto.randomBytes(4).toString('hex')}`;
    if (existing) db.prepare('UPDATE integrations SET name=?, config=?, secrets=?, status=?, retries=0, next_retry=NULL WHERE id=?').run(String(name || def.name).slice(0, 80), JSON.stringify(cleanCfg), vault.encrypt(merged), status, iid);
    else db.prepare('INSERT INTO integrations (id, type, name, enabled, config, secrets, status, created) VALUES (?,?,?,?,?,?,?,?)').run(iid, type, String(name || def.name).slice(0, 80), 1, JSON.stringify(cleanCfg), vault.encrypt(merged), status, now());
    if (status === 'processing') testIntegration(iid).catch(() => {});
    return { integration: publicIntegration(getIntegrationRow(iid)) };
  }

  // Revela segredos de entrada (URL/token do webhook) só para o operador autenticado.
  function inboundInfo(id) {
    const r = getIntegrationRow(id); if (!r) return null;
    const s = vault.decrypt(r.secrets);
    return { path: `/api/hooks/${r.id}`, hook_token: s.hook_token, webhook_secret: s.webhook_secret, verify_token: s.verify_token };
  }

  function setStatus(id, status, extra = {}) {
    const r = getIntegrationRow(id);
    db.prepare('UPDATE integrations SET status=?, last_test=?, last_error=?, latency_ms=?, retries=?, next_retry=? WHERE id=?')
      .run(status, now(), extra.error ?? null, extra.latency ?? null, extra.retries ?? r.retries, extra.next_retry ?? null, id);
    if (r.status !== status) ingest({ source: EXT_SOURCE[r.type] || 'CONNECT', target: 'GUARDIAN', type: 'integration.status', status: status === 'failed' ? 'error' : status === 'online' ? 'ok' : 'pending', result: `${r.name}: ${r.status} → ${status}`, duration_ms: extra.latency ?? null, data: { integration: id } });
    broadcast('integration', publicIntegration(getIntegrationRow(id)));
  }

  async function testIntegration(id, { auto = false } = {}) {
    const r = getIntegrationRow(id); if (!r) return { error: 'não encontrado' };
    const def = CATALOG[r.type]; const cfg = JSON.parse(r.config); const sec = vault.decrypt(r.secrets);
    const miss = missingFields(r.type, cfg, sec);
    if (miss.length) { setStatus(id, 'awaiting_config', { error: `Falta: ${miss.join(', ')}` }); return { ok: false, detail: `Falta configurar: ${miss.join(', ')}` }; }
    setStatus(id, auto ? 'recovering' : 'processing', { retries: r.retries, next_retry: r.next_retry });
    let out;
    try { out = await def.test(cfg, sec); } catch (e) { out = { ok: false, detail: e.message }; }
    if (out.ok) {
      if (auto && r.retries) ingest({ source: 'GUARDIAN', target: EXT_SOURCE[r.type], type: 'recovery', result: `${r.name} recuperada após ${r.retries} tentativa(s)`, data: { integration: id } });
      setStatus(id, 'online', { latency: out.latency ?? null, retries: 0 });
    } else {
      const retries = (auto ? r.retries + 1 : 1);
      const delay = Math.min(30e3 * 2 ** (retries - 1), 10 * 60e3);
      const giveUp = retries > policy.maxAutoRetries;
      setStatus(id, 'failed', { error: out.detail, latency: out.latency ?? null, retries, next_retry: giveUp || !r.enabled ? null : new Date(Date.now() + delay).toISOString() });
      if (auto) ingest({ source: 'GUARDIAN', target: EXT_SOURCE[r.type], type: 'retry', status: 'error', result: `${r.name}: tentativa ${retries} falhou${giveUp ? ' — desisti, precisa de ação humana' : ''}`, error: { message: out.detail }, data: { integration: id } });
    }
    return out;
  }

  function toggleIntegration(id, enabled) {
    const r = getIntegrationRow(id); if (!r) return { error: 'não encontrado' };
    db.prepare('UPDATE integrations SET enabled=?, next_retry=NULL, retries=0 WHERE id=?').run(enabled ? 1 : 0, id);
    if (enabled) testIntegration(id).catch(() => {}); else broadcast('integration', publicIntegration(getIntegrationRow(id)));
    return { ok: true };
  }
  function deleteIntegration(id) { db.prepare('DELETE FROM integrations WHERE id=?').run(id); broadcast('integration', { id, deleted: true }); return { ok: true }; }

  // ---------- MÉTRICAS DE NEGÓCIO ----------
  function metrics(days = 30) {
    const since = ago(days * 864e5);
    const count = (t) => db.prepare('SELECT COUNT(*) n FROM events WHERE type = ? AND ts > ?').get(t, since).n;
    const sum = (t) => db.prepare('SELECT COALESCE(SUM(value),0) s FROM events WHERE type = ? AND ts > ?').get(t, since).s;
    const aiUsd = db.prepare(`SELECT json FROM events WHERE ts > ? AND json LIKE '%cost_usd%'`).all(since).reduce((a, r) => a + (JSON.parse(r.json).resources?.cost_usd || 0), 0);
    const leadsContacted = count('lead.contacted'); const won = count('deal.won');
    const startedProjects = db.prepare(`SELECT project_id, MIN(ts) t FROM events WHERE type='project.started' AND project_id IS NOT NULL AND ts > ? GROUP BY project_id`).all(since);
    const delivered = db.prepare(`SELECT project_id, MIN(ts) t FROM events WHERE type='site.delivered' AND project_id IS NOT NULL AND ts > ? GROUP BY project_id`).all(since);
    const dmap = new Map(delivered.map((d) => [d.project_id, d.t]));
    const durs = startedProjects.filter((p) => dmap.has(p.project_id)).map((p) => new Date(dmap.get(p.project_id)) - new Date(p.t));
    const negotiating = db.prepare(`SELECT COUNT(DISTINCT project_id) n FROM events WHERE type='deal.negotiating' AND ts > ? AND project_id NOT IN (SELECT project_id FROM events WHERE type IN ('deal.won','deal.lost') AND project_id IS NOT NULL)`).get(since).n;
    const revenue = sum('payment.received'); const costs = sum('cost.incurred');
    const series = db.prepare(`SELECT substr(ts,1,10) d, type, COUNT(*) n, COALESCE(SUM(value),0) v FROM events WHERE ts > ? AND type IN ('lead.found','lead.contacted','deal.won','site.delivered','payment.received','cost.incurred') GROUP BY d, type ORDER BY d`).all(ago(14 * 864e5));
    const total = db.prepare('SELECT COUNT(*) n FROM events WHERE ts > ?').get(since).n;
    return {
      days, hasData: total > 0, totalEvents: total,
      leadsFound: count('lead.found'), leadsContacted, replies: count('reply.received'), negotiating, dealsWon: won, dealsLost: count('deal.lost'),
      conversionRate: leadsContacted ? won / leadsContacted : null,
      projectsInProgress: startedProjects.length - startedProjects.filter((p) => dmap.has(p.project_id)).length,
      sitesDelivered: count('site.delivered'), revenue, costs, aiCostUsd: aiUsd, profit: revenue - costs,
      avgProjectMs: durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : null,
      series,
    };
  }

  // ---------- SAÚDE E DIAGNÓSTICO ----------
  function health() {
    const since1h = ago(36e5);
    const e1h = db.prepare('SELECT COUNT(*) n, SUM(status = ?) errs FROM events WHERE ts > ?').get('error', since1h);
    const integ = listIntegrations();
    const ag = agentsView();
    const recoveries = db.prepare(`SELECT COUNT(*) n FROM events WHERE type IN ('retry','recovery') AND ts > ?`).get(ago(864e5)).n;
    const incidents = listEvents({ limit: 400 }).filter((e) => e.status === 'error' || ['agent.inactive', 'retry', 'recovery', 'agent.recovered'].includes(e.type)).slice(-30);
    const perMin = db.prepare(`SELECT substr(ts,1,16) m, COUNT(*) n, SUM(status='error') e FROM events WHERE ts > ? GROUP BY m ORDER BY m`).all(since1h);
    const mem = process.memoryUsage();
    return {
      server: { startedAt: runtime.startedAt, uptimeSec: Math.round(process.uptime()), rssMb: Math.round(mem.rss / 1048576), heapMb: Math.round(mem.heapUsed / 1048576), ingested: runtime.ingested, rejected: runtime.rejected, sseClients: listeners.size, lastWatch: runtime.lastWatch, node: process.version },
      events1h: e1h.n, errors1h: e1h.errs || 0, errorRate1h: e1h.n ? (e1h.errs || 0) / e1h.n : 0,
      agents: { total: ag.length, online: ag.filter((a) => !['offline', 'not_connected'].includes(a.state)).length, offline: ag.filter((a) => a.state === 'offline').length, notConnected: ag.filter((a) => a.state === 'not_connected').length },
      integrations: integ.map((i) => ({ id: i.id, name: i.name, type: i.type, status: i.status, latency_ms: i.latency_ms, last_test: i.last_test, last_error: i.last_error, retries: i.retries, next_retry: i.next_retry })),
      recoveries24h: recoveries, incidents, perMinute: perMin,
    };
  }

  function diagnostics() {
    const out = [];
    const ag = agentsView();
    const nc = ag.filter((a) => a.state === 'not_connected');
    if (nc.length === ag.length - 1) out.push({ level: 'info', title: 'Nenhum agente conectado ainda', detail: 'Os agentes precisam enviar heartbeat para /api/events (veja o guia em CONNECT). Até lá, o modo real mostra o cérebro em repouso.' });
    for (const a of ag) {
      if (a.state === 'offline') out.push({ level: 'warn', agent: a.id, title: `${a.id} sem heartbeat`, detail: `Último sinal ${new Date(a.last_seen).toLocaleString('pt-BR')}. Verifique o processo/hospedagem do agente.` });
      if (a.kpi.events24h >= 10 && a.kpi.errorRate > 0.2) out.push({ level: 'error', agent: a.id, title: `${a.id} com ${(a.kpi.errorRate * 100).toFixed(0)}% de erro`, detail: 'Taxa de erro alta nas últimas 24h. Abra o agente no NEURAL VIEW para ver os erros recentes.' });
      if (a.queue != null && a.queue > 20) out.push({ level: 'warn', agent: a.id, title: `Gargalo em ${a.id}`, detail: `Fila com ${a.queue} itens. Considere paralelizar ou reduzir a entrada de ${a.peers.filter((p) => p.dir === 'in').map((p) => p.id).join(', ') || 'agentes anteriores'}.` });
    }
    const stale = db.prepare(`SELECT s.source, s.project_id, s.ts, s.json FROM events s WHERE s.type='task.started' AND s.ts < ? AND s.ts > ? AND NOT EXISTS (SELECT 1 FROM events c WHERE c.source=s.source AND c.type IN ('task.completed','task.failed') AND c.ts > s.ts)`).all(ago(policy.staleTaskAfterMin * 60e3), ago(864e5));
    for (const s of stale.slice(0, 5)) out.push({ level: 'warn', agent: s.source, title: `Tarefa travada em ${s.source}`, detail: `"${JSON.parse(s.json).result ?? 'tarefa'}" iniciada em ${new Date(s.ts).toLocaleString('pt-BR')} sem conclusão.` });
    const slow = db.prepare(`SELECT source, AVG(duration_ms) a, COUNT(*) n FROM events WHERE ts > ? AND duration_ms IS NOT NULL GROUP BY source HAVING n >= 5 ORDER BY a DESC LIMIT 1`).get(ago(864e5));
    if (slow) out.push({ level: 'info', agent: slow.source, title: `Maior tempo médio: ${slow.source}`, detail: `${Math.round(slow.a / 1000)}s por tarefa em ${slow.n} execuções. É o candidato natural a otimização.` });
    for (const i of listIntegrations()) {
      if (i.status === 'awaiting_config') out.push({ level: 'info', title: `${i.name} aguardando configuração`, detail: `Falta: ${i.missing.join(', ')}` });
      if (i.status === 'failed' && !i.next_retry && i.enabled) out.push({ level: 'error', title: `${i.name} parou de tentar`, detail: `${i.last_error}. Corrija a configuração e clique em Testar.` });
    }
    const pend = db.prepare(`SELECT COUNT(*) n FROM commands WHERE status='pending_approval'`).get().n;
    if (pend) out.push({ level: 'warn', title: `${pend} aprovação(ões) pendente(s)`, detail: 'Agentes aguardando sua decisão no COMMAND CENTER.' });
    return out;
  }

  // ---------- WATCHDOG (GUARDIAN) ----------
  async function watch() {
    runtime.lastWatch = now();
    const limitMs = policy.agentInactiveAfterSec * 1000;
    for (const row of db.prepare('SELECT * FROM agents_state').all()) {
      if (row.id === 'GUARDIAN') continue;
      const st = JSON.parse(row.json);
      if (!st.inactive && Date.now() - new Date(row.last_seen).getTime() > limitMs) {
        st.inactive = true;
        db.prepare('UPDATE agents_state SET json=? WHERE id=?').run(JSON.stringify(st), row.id);
        ingest({ source: 'GUARDIAN', target: row.id, type: 'agent.inactive', status: 'error', result: `${row.id} sem heartbeat há mais de ${policy.agentInactiveAfterSec}s`, data: { origin: 'watchdog', last_seen: row.last_seen } });
        issueCommand({ target: row.id, action: 'restart', reason: 'GUARDIAN: agente inativo. Reinício exige sua aprovação.', origin: 'GUARDIAN' });
      }
    }
    for (const r of db.prepare(`SELECT * FROM integrations WHERE enabled=1 AND status='failed' AND next_retry IS NOT NULL AND next_retry < ?`).all(now())) {
      await testIntegration(r.id, { auto: true }).catch(() => {});
    }
    for (const r of db.prepare(`SELECT * FROM integrations WHERE enabled=1 AND status IN ('online','failed')`).all()) {
      const def = CATALOG[r.type]; if (!def.poll) continue;
      const ps = pollState.get(r.id) || { last: 0 };
      if (Date.now() - ps.last < def.poll * 1000) continue;
      ps.last = Date.now(); pollState.set(r.id, ps);
      if (r.type === 'http_health') {
        const before = r.status; const out = await testIntegration(r.id, { auto: r.status === 'failed' }).catch((e) => ({ ok: false, detail: e.message }));
        const cfg = JSON.parse(r.config);
        if (out.ok) ingest({ source: 'MONITOR', target: cfg.agent?.toUpperCase() || null, type: 'probe', status: 'ok', duration_ms: out.latency, result: out.detail });
        else if (before === 'online') ingest({ source: 'MONITOR', target: 'GUARDIAN', type: 'probe', status: 'error', result: `${r.name} fora do ar`, error: { message: out.detail } });
      } else if (r.type === 'n8n' && r.status === 'online') {
        try { for (const e of await pollN8n(r, JSON.parse(r.config), vault.decrypt(r.secrets), ps)) ingest(e); }
        catch (e) { setStatus(r.id, 'failed', { error: e.message, retries: 1, next_retry: new Date(Date.now() + 30e3).toISOString() }); }
      }
    }
    db.prepare('DELETE FROM events WHERE ts < ?').run(ago(policy.retentionDays * 864e5));
  }

  return {
    runtime, agents, policy,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    ingest, listEvents, agentsView, agentDetail,
    issueCommand, decide, listCommands, agentPull, agentAck,
    listIntegrations, saveIntegration, testIntegration, toggleIntegration, deleteIntegration, inboundInfo, getIntegrationRow,
    metrics, health, diagnostics, watch,
    catalog: () => Object.entries(CATALOG).map(([type, d]) => ({ type, name: d.name, category: d.category, cost: d.cost, description: d.description, fields: d.fields, permissions: d.permissions, instructions: d.instructions, inbound: !!d.inbound })),
  };
}
