// CONNECT — catálogo de integrações, testes reais de conexão e webhooks de entrada.
// Prioridade: gratuitas ou de baixo custo. Nenhuma integração envia mensagem externa sozinha.
import crypto from 'node:crypto';

async function http(url, { headers = {}, method = 'GET', body, timeout = 8000 } = {}) {
  const t0 = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { method, headers, body, signal: ctrl.signal, redirect: 'follow' });
    const latency = Math.round(performance.now() - t0);
    let json = null;
    const text = await res.text();
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { ok: res.ok, status: res.status, latency, json, text: text.slice(0, 300) };
  } catch (e) {
    return { ok: false, status: 0, latency: Math.round(performance.now() - t0), error: e.name === 'AbortError' ? 'timeout' : e.message };
  } finally {
    clearTimeout(timer);
  }
}

const explain = (r, svc) => {
  if (r.status === 401 || r.status === 403) return `${svc} recusou a credencial (HTTP ${r.status}). Gere uma nova chave e cole aqui.`;
  if (r.status === 404) return `${svc} respondeu 404: confira o endereço / ID informado.`;
  if (r.status === 0) return `Sem resposta de ${svc} (${r.error}). Verifique a URL, firewall ou se o serviço está no ar.`;
  return `${svc} respondeu HTTP ${r.status}.`;
};

function validUrl(u) {
  try { const x = new URL(u); return ['http:', 'https:'].includes(x.protocol) ? x : null; } catch { return null; }
}

export const CATALOG = {
  webhook_in: {
    name: 'Webhook universal', category: 'Eventos', cost: 'Grátis',
    description: 'Qualquer ferramenta (n8n, Make, Zapier, scripts, seus agentes) envia eventos no padrão nc.event/1 para uma URL exclusiva.',
    fields: [],
    permissions: ['Receber eventos (somente entrada)'],
    instructions: ['Salve a integração para gerar a URL exclusiva.', 'No seu agente ou no n8n, faça POST JSON para a URL com o evento (ou lista de eventos).', 'Use o botão "Testar" para enviar um evento de verificação.'],
    inbound: true,
    async test() { return { ok: true, latency: 0, detail: 'Pronto para receber eventos.', services: ['POST /api/hooks/:id'] }; },
  },
  github: {
    name: 'GitHub', category: 'Desenvolvimento', cost: 'Grátis',
    description: 'Commits, pull requests, CI e deploys dos sites viram impulsos no DEVELOPER / REVIEWER / DELIVERY.',
    fields: [
      { key: 'repo', label: 'Repositório (dono/nome)', required: true, placeholder: 'gabriel/sites-clientes' },
      { key: 'token', label: 'Token (fine-grained, somente leitura)', secret: true, required: true, placeholder: 'github_pat_...' },
      { key: 'webhook_secret', label: 'Segredo do webhook (opcional)', secret: true, placeholder: 'gerado automaticamente se vazio' },
    ],
    permissions: ['Leitura de metadados do repositório', 'Receber webhooks: push, pull_request, workflow_run, deployment_status'],
    instructions: ['Crie um token em github.com/settings/personal-access-tokens com acesso de leitura ao repositório.', 'No repositório: Settings → Webhooks → Add webhook, cole a URL de entrada mostrada aqui, Content type: application/json, e o segredo.'],
    inbound: true,
    async test(c, s) {
      if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo || '')) return { ok: false, detail: 'Repositório deve ser "dono/nome".' };
      const r = await http(`https://api.github.com/repos/${c.repo}`, { headers: { Authorization: `Bearer ${s.token}`, 'User-Agent': 'neural-core', Accept: 'application/vnd.github+json' } });
      if (!r.ok) return { ok: false, latency: r.latency, detail: explain(r, 'GitHub') };
      return { ok: true, latency: r.latency, detail: `Repositório ${r.json.full_name} acessível (${r.json.private ? 'privado' : 'público'}).`, services: ['repos', 'webhooks'] };
    },
  },
  n8n: {
    name: 'n8n', category: 'Automação', cost: 'Grátis (self-hosted)',
    description: 'Lê execuções dos workflows do n8n (sucesso, falha, duração) e as transforma em eventos. Seus workflows também podem postar eventos direto no webhook universal.',
    fields: [
      { key: 'base_url', label: 'URL do n8n', required: true, placeholder: 'http://localhost:5678' },
      { key: 'api_key', label: 'API key do n8n', secret: true, required: true, placeholder: 'n8n_api_...' },
      { key: 'agent_map', label: 'Mapa workflow→agente (opcional, JSON)', placeholder: '{"Prospecção Google Maps":"SCOUT"}' },
    ],
    permissions: ['Listar workflows', 'Ler execuções (sem dados de clientes)'],
    instructions: ['No n8n: Settings → n8n API → Create an API key.', 'Cole a URL base e a chave. O NEURAL CORE consulta execuções a cada 60s.'],
    poll: 60,
    async test(c, s) {
      const u = validUrl(c.base_url); if (!u) return { ok: false, detail: 'URL inválida.' };
      const r = await http(new URL('/api/v1/workflows?limit=50', u).href, { headers: { 'X-N8N-API-KEY': s.api_key } });
      if (!r.ok) return { ok: false, latency: r.latency, detail: explain(r, 'n8n') };
      const wfs = (r.json?.data || []).map((w) => `${w.active ? '●' : '○'} ${w.name}`);
      return { ok: true, latency: r.latency, detail: `${wfs.length} workflow(s) encontrados.`, services: wfs.slice(0, 20) };
    },
  },
  whatsapp_cloud: {
    name: 'WhatsApp Cloud API (oficial Meta)', category: 'Comunicação', cost: 'Grátis p/ receber; envio cobrado pela Meta',
    description: 'Recebe respostas de clientes como eventos (sem guardar conteúdo ou número). Envio de mensagens sempre exige aprovação no COMMAND CENTER.',
    fields: [
      { key: 'phone_number_id', label: 'Phone number ID', required: true, placeholder: '1234567890' },
      { key: 'access_token', label: 'Access token (System User)', secret: true, required: true },
      { key: 'app_secret', label: 'App secret (valida assinatura do webhook)', secret: true },
      { key: 'verify_token', label: 'Verify token do webhook', secret: true, placeholder: 'gerado automaticamente se vazio' },
    ],
    permissions: ['Ler dados do número', 'Receber webhooks de mensagens', 'Enviar mensagens: BLOQUEADO sem aprovação humana'],
    instructions: ['Crie um app em developers.facebook.com → WhatsApp → API Setup.', 'Copie o Phone number ID e gere um token permanente via System User.', 'Em Webhooks, use a URL de entrada e o verify token daqui; assine o campo "messages".', 'Para produção é preciso URL pública HTTPS (ex.: Cloudflare Tunnel, gratuito).'],
    inbound: true,
    async test(c, s) {
      if (!/^\d{5,20}$/.test(c.phone_number_id || '')) return { ok: false, detail: 'Phone number ID deve ser numérico.' };
      const r = await http(`https://graph.facebook.com/v21.0/${c.phone_number_id}?fields=verified_name,quality_rating`, { headers: { Authorization: `Bearer ${s.access_token}` } });
      if (!r.ok) return { ok: false, latency: r.latency, detail: explain(r, 'Meta Graph API') };
      return { ok: true, latency: r.latency, detail: `Número verificado: ${r.json.verified_name ?? 'ok'} · qualidade ${r.json.quality_rating ?? '—'}.`, services: ['messages (entrada)'] };
    },
  },
  anthropic: {
    name: 'Anthropic (Claude)', category: 'IA', cost: 'Pago por uso',
    description: 'Verifica acesso aos modelos Claude usados pelos agentes.',
    fields: [{ key: 'api_key', label: 'API key', secret: true, required: true, placeholder: 'sk-ant-...' }],
    permissions: ['Listar modelos'],
    instructions: ['Gere a chave em console.anthropic.com → API Keys.'],
    async test(c, s) {
      const r = await http('https://api.anthropic.com/v1/models', { headers: { 'x-api-key': s.api_key, 'anthropic-version': '2023-06-01' } });
      if (!r.ok) return { ok: false, latency: r.latency, detail: explain(r, 'Anthropic') };
      const models = (r.json?.data || []).map((m) => m.id);
      return { ok: true, latency: r.latency, detail: `${models.length} modelos disponíveis.`, services: models.slice(0, 15) };
    },
  },
  openai: {
    name: 'OpenAI', category: 'IA', cost: 'Pago por uso',
    description: 'Verifica acesso aos modelos usados pelos agentes.',
    fields: [{ key: 'api_key', label: 'API key', secret: true, required: true, placeholder: 'sk-...' }],
    permissions: ['Listar modelos'],
    instructions: ['Gere a chave em platform.openai.com/api-keys.'],
    async test(c, s) {
      const r = await http('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${s.api_key}` } });
      if (!r.ok) return { ok: false, latency: r.latency, detail: explain(r, 'OpenAI') };
      const models = (r.json?.data || []).map((m) => m.id).filter((m) => /gpt|o\d/.test(m));
      return { ok: true, latency: r.latency, detail: `${models.length} modelos disponíveis.`, services: models.slice(0, 15) };
    },
  },
  telegram: {
    name: 'Telegram Bot', category: 'Comunicação', cost: 'Grátis',
    description: 'Canal interno para alertas do GUARDIAN e aprovações. Não fala com clientes.',
    fields: [
      { key: 'bot_token', label: 'Token do bot (@BotFather)', secret: true, required: true },
      { key: 'chat_id', label: 'Chat ID para alertas', placeholder: '123456789' },
    ],
    permissions: ['Ler identidade do bot', 'Enviar alertas internos (somente seu chat)'],
    instructions: ['Fale com @BotFather → /newbot e copie o token.', 'Envie uma mensagem ao bot e descubra seu chat_id via api.telegram.org/bot<TOKEN>/getUpdates.'],
    async test(c, s) {
      const r = await http(`https://api.telegram.org/bot${s.bot_token}/getMe`);
      if (!r.ok) return { ok: false, latency: r.latency, detail: explain(r, 'Telegram') };
      return { ok: true, latency: r.latency, detail: `Bot @${r.json.result.username} ativo.`, services: ['alertas'] };
    },
  },
  supabase: {
    name: 'Supabase', category: 'Banco de dados', cost: 'Grátis (plano free)',
    description: 'Verifica o banco usado pelos agentes (leads, projetos).',
    fields: [
      { key: 'url', label: 'Project URL', required: true, placeholder: 'https://xxxx.supabase.co' },
      { key: 'key', label: 'anon key (ou service key)', secret: true, required: true },
    ],
    permissions: ['Checar disponibilidade da API REST'],
    instructions: ['Supabase → Project Settings → API: copie URL e anon key.'],
    async test(c, s) {
      const u = validUrl(c.url); if (!u) return { ok: false, detail: 'URL inválida.' };
      const r = await http(new URL('/rest/v1/', u).href, { headers: { apikey: s.key, Authorization: `Bearer ${s.key}` } });
      if (!r.ok && r.status !== 404) return { ok: false, latency: r.latency, detail: explain(r, 'Supabase') };
      return { ok: true, latency: r.latency, detail: 'API REST respondendo.', services: ['rest/v1'] };
    },
  },
  http_health: {
    name: 'Monitor HTTP', category: 'Infraestrutura', cost: 'Grátis',
    description: 'Checa periodicamente qualquer serviço/site (latência e disponibilidade). Útil para os sites entregues e para os próprios agentes.',
    fields: [
      { key: 'url', label: 'URL', required: true, placeholder: 'https://site-do-cliente.com.br' },
      { key: 'agent', label: 'Agente relacionado (opcional)', placeholder: 'DELIVERY' },
    ],
    permissions: ['Requisição GET periódica'],
    instructions: ['Informe a URL. O teste roda a cada 60s.'],
    poll: 60,
    async test(c) {
      const u = validUrl(c.url); if (!u) return { ok: false, detail: 'URL inválida.' };
      const r = await http(u.href, { timeout: 10000 });
      if (!r.ok) return { ok: false, latency: r.latency, detail: explain(r, u.host) };
      return { ok: true, latency: r.latency, detail: `HTTP ${r.status} em ${r.latency} ms.`, services: [u.host] };
    },
  },
};

export const EXT_SOURCE = { github: 'GITHUB', n8n: 'N8N', whatsapp_cloud: 'WHATSAPP', webhook_in: 'WEBHOOK', anthropic: 'ANTHROPIC', openai: 'OPENAI', telegram: 'TELEGRAM', supabase: 'SUPABASE', http_health: 'MONITOR' };

export function missingFields(type, config, secrets) {
  const def = CATALOG[type];
  return def.fields.filter((f) => f.required && !(f.secret ? secrets[f.key] : config[f.key])).map((f) => f.label);
}

const hmac = (secret, body) => 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
const sigOk = (a, b) => { const x = Buffer.from(a || ''); const y = Buffer.from(b || ''); return x.length === y.length && crypto.timingSafeEqual(x, y); };

/**
 * Converte um webhook de entrada em eventos nc.event/1.
 * Retorna { events: [...] } ou { error, status }.
 */
export function parseInbound(integ, secrets, req, rawBody) {
  let body;
  try { body = rawBody.length ? JSON.parse(rawBody) : {}; } catch { return { error: 'JSON inválido', status: 400 }; }
  if (integ.type === 'webhook_in') {
    const tok = req.headers['x-nc-token'] || new URL(req.url, 'http://x').searchParams.get('token');
    if (!sigOk(tok, secrets.hook_token)) return { error: 'token inválido', status: 401 };
    return { events: Array.isArray(body) ? body.slice(0, 200) : [body] };
  }
  if (integ.type === 'github') {
    if (!sigOk(req.headers['x-hub-signature-256'], hmac(secrets.webhook_secret, rawBody))) return { error: 'assinatura inválida', status: 401 };
    const ev = req.headers['x-github-event'];
    const repo = body.repository?.full_name;
    if (ev === 'ping') return { events: [{ source: 'GITHUB', type: 'integration.ping', result: `Webhook ativo em ${repo}` }] };
    if (ev === 'push') return { events: [{ source: 'GITHUB', target: 'DEVELOPER', type: 'repo.push', result: `${body.commits?.length ?? 0} commit(s) em ${repo}@${String(body.ref).replace('refs/heads/', '')}`, data: { repo } }] };
    if (ev === 'pull_request') return { events: [{ source: 'GITHUB', target: 'REVIEWER', type: 'repo.pull_request', result: `PR #${body.number} ${body.action}: ${body.pull_request?.title ?? ''}`, data: { repo, action: body.action } }] };
    if (ev === 'workflow_run' && body.action === 'completed') {
      const w = body.workflow_run; const ok = w.conclusion === 'success';
      return { events: [{ source: 'GITHUB', target: ok ? 'DELIVERY' : 'GUARDIAN', type: 'ci.completed', status: ok ? 'ok' : 'error', duration_ms: new Date(w.updated_at) - new Date(w.run_started_at), result: `${w.name}: ${w.conclusion}`, data: { repo } }] };
    }
    if (ev === 'deployment_status') return { events: [{ source: 'GITHUB', target: 'DELIVERY', type: 'deploy.status', status: body.deployment_status?.state === 'success' ? 'ok' : body.deployment_status?.state === 'failure' ? 'error' : 'running', result: `Deploy ${body.deployment_status?.state} (${body.deployment?.environment})`, data: { repo } }] };
    return { events: [] };
  }
  if (integ.type === 'whatsapp_cloud') {
    if (secrets.app_secret && !sigOk(req.headers['x-hub-signature-256'], hmac(secrets.app_secret, rawBody))) return { error: 'assinatura inválida', status: 401 };
    const events = [];
    for (const entry of body.entry || []) for (const ch of entry.changes || []) {
      for (const m of ch.value?.messages || []) {
        // Privacidade: nunca guarda número nem conteúdo, só um identificador irreversível.
        const contact = crypto.createHash('sha256').update(String(m.from)).digest('hex').slice(0, 12);
        events.push({ source: 'WHATSAPP', target: 'SALES', type: 'reply.received', result: `Mensagem (${m.type}) recebida`, project_id: `lead-${contact}`, data: { channel: 'whatsapp', message_type: m.type, contact_ref: contact } });
      }
      for (const st of ch.value?.statuses || []) events.push({ source: 'WHATSAPP', target: 'OUTREACH', type: 'message.status', result: `Status: ${st.status}`, status: st.status === 'failed' ? 'error' : 'ok' });
    }
    return { events };
  }
  return { error: 'integração não aceita webhooks', status: 400 };
}

export async function pollN8n(integ, cfg, sec, state) {
  const u = validUrl(cfg.base_url); if (!u) return [];
  const r = await http(new URL('/api/v1/executions?limit=25', u).href, { headers: { 'X-N8N-API-KEY': sec.api_key } });
  if (!r.ok) throw new Error(explain(r, 'n8n'));
  let map = {};
  try { map = cfg.agent_map ? JSON.parse(cfg.agent_map) : {}; } catch { /* ignore */ }
  const execs = (r.json?.data || []).filter((e) => e.finished !== undefined || e.stoppedAt);
  const lastId = Number(state.lastExecId || 0);
  const fresh = execs.filter((e) => Number(e.id) > lastId && e.stoppedAt).sort((a, b) => a.id - b.id);
  if (execs.length) state.lastExecId = Math.max(lastId, ...execs.map((e) => Number(e.id)));
  if (!lastId) return []; // primeira leitura: só marca posição, não reprocessa histórico
  return fresh.map((e) => ({
    source: 'N8N', target: map[e.workflowData?.name] || map[e.workflowId] || null, type: 'automation.execution',
    status: e.status === 'error' || e.finished === false ? 'error' : 'ok',
    duration_ms: new Date(e.stoppedAt) - new Date(e.startedAt),
    result: `Workflow ${e.workflowData?.name ?? e.workflowId}: ${e.status ?? (e.finished ? 'success' : 'error')}`,
    data: { workflowId: e.workflowId, mode: e.mode },
  }));
}
