// Padrão universal de eventos NEURAL CORE — "nc.event/1".
// Toda comunicação entre agentes, integrações e o servidor passa por aqui.
import crypto from 'node:crypto';

export const SCHEMA = 'nc.event/1';
export const STATUSES = ['ok', 'running', 'pending', 'retry', 'error'];

// Tipos conhecidos. Outros tipos são aceitos (formato "dominio.acao"), mas estes
// alimentam automaticamente os indicadores de BUSINESS INTELLIGENCE e SYSTEM HEALTH.
export const KNOWN_TYPES = {
  'heartbeat': 'Sinal de vida do agente',
  'message': 'Mensagem / transferência de informação entre agentes',
  'task.started': 'Tarefa iniciada',
  'task.completed': 'Tarefa concluída',
  'task.failed': 'Tarefa falhou',
  'lead.found': 'Cliente potencial identificado',
  'lead.qualified': 'Lead qualificado',
  'lead.contacted': 'Cliente contatado',
  'reply.received': 'Resposta recebida do cliente',
  'deal.negotiating': 'Negociação em andamento',
  'deal.won': 'Venda fechada',
  'deal.lost': 'Venda perdida',
  'project.started': 'Projeto iniciado',
  'project.stage': 'Projeto mudou de etapa',
  'revision.requested': 'Cliente pediu alterações',
  'site.delivered': 'Site entregue',
  'payment.received': 'Pagamento recebido (value em BRL)',
  'cost.incurred': 'Custo operacional (value em BRL)',
  'approval.requested': 'Agente pede autorização humana',
  'approval.decided': 'Decisão humana registrada',
  'command.issued': 'Comando emitido',
  'command.ack': 'Agente confirmou comando',
  'retry': 'Nova tentativa controlada',
  'recovery': 'Recuperação de falha',
  'agent.inactive': 'Agente parou de responder',
  'agent.recovered': 'Agente voltou a responder',
  'integration.status': 'Integração mudou de estado',
  'diagnostic': 'Diagnóstico automático',
};

const ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const TYPE_RE = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/;
const SENSITIVE_KEY = /pass(word)?|secret|token|api[_-]?key|authorization|cookie|cpf|cnpj|e-?mail|phone|telefone|celular|whatsapp_number|wa_id|address|endereco|rg\b|card|cartao/i;

// Mascara dados pessoais em texto livre: e-mails, telefones BR, CPF, tokens longos.
export function scrubText(s) {
  if (typeof s !== 'string') return s;
  return s
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[cpf]')
    .replace(/(\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}\b/g, '[telefone]')
    .replace(/\b(sk|ghp|gho|github_pat|xox[bp]|EAA)[A-Za-z0-9_-]{10,}/g, '[credencial]');
}

export function scrub(value, depth = 0) {
  if (depth > 6) return '[profundo]';
  if (typeof value === 'string') return scrubText(value).slice(0, 2000);
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => scrub(v, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 60)) {
      out[k] = SENSITIVE_KEY.test(k) ? '[protegido]' : scrub(v, depth + 1);
    }
    return out;
  }
  return value;
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Valida e normaliza um evento. Retorna { event } ou { error }. */
export function normalizeEvent(input, { defaultSource } = {}) {
  if (!input || typeof input !== 'object') return { error: 'evento deve ser um objeto JSON' };
  const source = String(input.source ?? defaultSource ?? '').toUpperCase();
  if (!ID_RE.test(source)) return { error: 'source inválido (A-Z, 0-9, _ . : -; até 64)' };
  const type = String(input.type ?? '');
  if (!TYPE_RE.test(type) || type.length > 64) return { error: 'type inválido (ex: task.completed)' };
  let target = input.target == null ? null : String(input.target).toUpperCase();
  if (target !== null && !ID_RE.test(target)) return { error: 'target inválido' };
  const status = STATUSES.includes(input.status) ? input.status : (type.endsWith('.failed') ? 'error' : 'ok');
  let ts = new Date();
  if (input.ts) {
    const t = new Date(input.ts);
    if (isNaN(t)) return { error: 'ts inválido (ISO 8601)' };
    // Não aceita eventos do futuro (> 5 min) — protege indicadores.
    if (t.getTime() - Date.now() < 5 * 60e3) ts = t;
  }
  const r = input.resources && typeof input.resources === 'object' ? input.resources : {};
  const resources = {
    tokens_in: num(r.tokens_in), tokens_out: num(r.tokens_out), cost_usd: num(r.cost_usd),
    cpu_ms: num(r.cpu_ms), mem_mb: num(r.mem_mb), api_calls: num(r.api_calls),
  };
  for (const k of Object.keys(resources)) if (resources[k] === null) delete resources[k];
  let error = null;
  if (input.error) {
    error = typeof input.error === 'string'
      ? { message: scrubText(input.error).slice(0, 500) }
      : { code: input.error.code ? String(input.error.code).slice(0, 64) : undefined, message: scrubText(String(input.error.message ?? '')).slice(0, 500) };
  }
  const data = input.data && typeof input.data === 'object' ? scrub(input.data) : undefined;
  if (data && JSON.stringify(data).length > 16384) return { error: 'data excede 16KB' };
  const id = input.id && ID_RE.test(String(input.id)) ? String(input.id) : crypto.randomUUID();
  return {
    event: {
      schema: SCHEMA,
      id,
      ts: ts.toISOString(),
      source,
      target,
      type,
      status,
      duration_ms: num(input.duration_ms),
      project_id: input.project_id ? String(input.project_id).slice(0, 64) : null,
      result: input.result != null ? scrubText(String(input.result)).slice(0, 500) : null,
      error,
      resources,
      model: input.model ? String(input.model).slice(0, 80) : null,
      value: num(input.value),
      data,
    },
  };
}
