// Cliente oficial NEURAL CORE para agentes (Node >= 18 ou navegador). Zero dependências.
//
//   import { NeuralCoreAgent } from './neural-core.js';
//   const agent = new NeuralCoreAgent({ url: 'http://localhost:7777', token: process.env.NC_INGEST_TOKEN, id: 'SCOUT', model: 'claude-haiku-5-5', tools: ['google-maps'] });
//   agent.onCommand(async (cmd) => { if (cmd.action === 'pause') paused = true; return 'ok'; });
//   agent.start();                                   // heartbeat a cada 30s + recebe comandos
//   await agent.task('Varrer padarias', async () => { ...; agent.emit('lead.found', { project_id: 'lead-1', result: 'Padaria X' }); });
//   const ok = await agent.requestApproval('spend', 'Comprar créditos de imagem', { amount: 25 });

export class NeuralCoreAgent {
  constructor({ url, token, id, model = null, tools = [], heartbeatMs = 30000 }) {
    if (!url || !token || !id) throw new Error('url, token e id são obrigatórios');
    Object.assign(this, { url: url.replace(/\/$/, ''), token, id: id.toUpperCase(), model, tools, heartbeatMs });
    this.status = 'idle'; this.currentTask = null; this.nextActions = []; this.queue = null;
    this.handlers = []; this.timer = null; this.pendingApprovals = new Map();
  }

  async #post(path, body) {
    const res = await fetch(this.url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`NEURAL CORE ${res.status}: ${data.error ?? JSON.stringify(data.errors ?? data)}`);
    return data;
  }

  /** Registra um evento no padrão nc.event/1. */
  emit(type, fields = {}) {
    return this.#post('/api/events', { source: this.id, type, model: this.model, ...fields }).catch((e) => console.error('[neural-core]', e.message));
  }

  /** Mensagem / transferência para outro agente (gera um impulso entre as regiões). */
  send(target, result, fields = {}) { return this.emit('message', { target, result, ...fields }); }

  async heartbeat() {
    try {
      const mem = typeof process !== 'undefined' ? Math.round(process.memoryUsage().rss / 1048576) : undefined;
      const r = await this.#post(`/api/agent/${this.id}/heartbeat`, { status: this.status, current_task: this.currentTask, next_actions: this.nextActions, tools: this.tools, model: this.model, mem_mb: mem, queue: this.queue });
      for (const cmd of r.commands ?? []) this.#handle(cmd);
    } catch (e) { console.error('[neural-core] heartbeat falhou:', e.message); }
  }

  async #handle(cmd) {
    const waiter = this.pendingApprovals.get(cmd.action);
    if (waiter) { this.pendingApprovals.delete(cmd.action); waiter(true); }
    let status = 'done', result = '';
    try { for (const h of this.handlers) { const r = await h(cmd); if (r) result = String(r); } }
    catch (e) { status = 'failed'; result = e.message; }
    await this.#post(`/api/agent/${this.id}/commands/${cmd.id}/ack`, { status, result }).catch(() => {});
  }

  onCommand(fn) { this.handlers.push(fn); return this; }
  start() { this.heartbeat(); this.timer = setInterval(() => this.heartbeat(), this.heartbeatMs); return this; }
  stop() { clearInterval(this.timer); }

  /** Executa uma tarefa medindo duração e registrando sucesso/falha automaticamente. */
  async task(name, fn, { project_id = null, target = null } = {}) {
    const t0 = Date.now(); this.status = 'busy'; this.currentTask = name;
    await this.emit('task.started', { result: name, project_id, status: 'running' });
    try {
      const out = await fn();
      await this.emit('task.completed', { result: typeof out === 'string' ? out : name, project_id, target, duration_ms: Date.now() - t0, resources: out?.resources });
      return out;
    } catch (e) {
      await this.emit('task.failed', { result: name, project_id, duration_ms: Date.now() - t0, error: { code: e.code, message: e.message } });
      throw e;
    } finally { this.status = 'idle'; this.currentTask = null; }
  }

  /** Pede autorização humana (gasto, mensagem externa, publicação…). Resolve true quando aprovado no COMMAND CENTER. */
  requestApproval(action, description, { amount = null, timeoutMs = 3600e3, project_id = null } = {}) {
    return new Promise((resolve) => {
      this.pendingApprovals.set(action, resolve);
      this.emit('approval.requested', { status: 'pending', result: description, project_id, data: { action, amount } });
      setTimeout(() => { if (this.pendingApprovals.delete(action)) resolve(false); }, timeoutMs);
    });
  }
}
