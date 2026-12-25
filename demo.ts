// DEMO EXPERIENCE — jornada completa de um cliente FICTÍCIO.
// Todos os eventos gerados aqui têm demo:true, ids "demo-*" e ficam só no navegador (nunca vão ao servidor).
import { AGENTS } from './agents';
import { flyTo, getState, patchSource, pushEvent, resetDemoSource, setState } from './store';
import type { AgentInfo, Health, Metrics, NCEvent } from './types';

type Ev = Partial<NCEvent> & { source: string; type: string; at: number };
export interface DemoStep { title: string; caption: string; focus: string | null; dur: number; events: Ev[]; zoom?: number }

const P = 'demo-p001';
export const DEMO_CLIENT = 'Padaria Pão Dourado (fictícia)';

export const STEPS: DemoStep[] = [
  { title: 'Identificação de oportunidade', focus: 'SCOUT', dur: 7, caption: 'SCOUT varre negócios locais e encontra quem não tem site — ou tem um site fraco.', events: [
    { at: 0.2, source: 'CORE', target: 'SCOUT', type: 'command.issued', result: 'Varredura: padarias e confeitarias, raio 15 km' },
    { at: 1.0, source: 'SCOUT', type: 'task.started', result: 'Varrendo 62 negócios no mapa', model: 'claude-haiku-5-5' },
    { at: 2.2, source: 'GOOGLE_MAPS', target: 'SCOUT', type: 'message', result: '62 perfis recebidos', resources: { api_calls: 62 } },
    { at: 3.4, source: 'SCOUT', type: 'lead.found', result: 'Confeitaria Aurora · score 71', project_id: 'demo-p002' },
    { at: 4.2, source: 'SCOUT', type: 'lead.found', result: 'Empório Serra · score 64', project_id: 'demo-p003' },
    { at: 5.0, source: 'SCOUT', type: 'lead.found', result: `${DEMO_CLIENT} · score 92`, project_id: P },
    { at: 6.0, source: 'SCOUT', type: 'task.completed', result: '3 oportunidades qualificadas', duration_ms: 5200, resources: { tokens_in: 18400, tokens_out: 2100, cost_usd: 0.03 } },
  ] },
  { title: 'Análise do potencial cliente', focus: 'CORE', dur: 6, caption: 'O CORE cruza avaliações, presença digital e ticket médio para decidir a prioridade.', events: [
    { at: 0.3, source: 'SCOUT', target: 'CORE', type: 'message', result: 'Relatório: 4,8★ (380 avaliações) · sem site · Instagram ativo', project_id: P },
    { at: 1.6, source: 'CORE', type: 'task.started', result: 'Calculando potencial de conversão', model: 'claude-opus-5-5', project_id: P },
    { at: 3.4, source: 'CORE', type: 'task.completed', result: 'Prioridade ALTA · chance estimada 38%', duration_ms: 1800, project_id: P, resources: { tokens_in: 6200, tokens_out: 900, cost_usd: 0.05 } },
    { at: 4.6, source: 'CORE', target: 'OUTREACH', type: 'message', result: 'Abrir contato com a Pão Dourado', project_id: P },
  ] },
  { title: 'Comunicação inicial', focus: 'OUTREACH', dur: 7, caption: 'Mensagem externa é sensível: OUTREACH pede aprovação humana antes de enviar pelo canal oficial.', events: [
    { at: 0.3, source: 'OUTREACH', type: 'task.started', result: 'Redigindo abordagem personalizada', model: 'claude-sonnet-5-5', project_id: P },
    { at: 1.8, source: 'OUTREACH', target: 'OPERATOR', type: 'approval.requested', status: 'pending', result: 'Enviar 1ª mensagem via WhatsApp Cloud API', project_id: P, data: { action: 'send_external' } },
    { at: 3.6, source: 'OPERATOR', target: 'OUTREACH', type: 'approval.decided', result: 'send_external: APROVADO', project_id: P },
    { at: 4.4, source: 'OUTREACH', target: 'WHATSAPP', type: 'lead.contacted', result: 'Mensagem enviada (template aprovado)', project_id: P },
    { at: 5.6, source: 'OUTREACH', target: 'SALES', type: 'message', result: 'Lead aguardando resposta → SALES assume', project_id: P },
  ] },
  { title: 'Qualificação comercial', focus: 'SALES', dur: 6, caption: 'O cliente respondeu. SALES qualifica orçamento, prazo e decisor.', events: [
    { at: 0.4, source: 'WHATSAPP', target: 'SALES', type: 'reply.received', result: 'Cliente respondeu: “quanto fica um site?”', project_id: P },
    { at: 1.6, source: 'SALES', type: 'task.started', result: 'Qualificando (BANT)', model: 'claude-sonnet-5-5', project_id: P },
    { at: 3.8, source: 'SALES', type: 'lead.qualified', result: 'Orçamento R$ 900–1.500 · prazo 10 dias · dono decide', project_id: P, resources: { tokens_in: 3100, tokens_out: 650, cost_usd: 0.01 } },
  ] },
  { title: 'Negociação', focus: 'SALES', dur: 7, caption: 'Proposta, objeção, contraproposta e fechamento.', events: [
    { at: 0.3, source: 'SALES', type: 'deal.negotiating', result: 'Proposta: landing + cardápio + domínio · R$ 1.400', project_id: P },
    { at: 2.0, source: 'WHATSAPP', target: 'SALES', type: 'reply.received', result: 'Objeção: “achei um pouco caro”', project_id: P },
    { at: 3.2, source: 'SALES', target: 'CORE', type: 'message', result: 'Margem permite desconto de 14%?', project_id: P },
    { at: 4.0, source: 'CORE', target: 'SALES', type: 'message', result: 'Autorizado até R$ 1.200', project_id: P },
    { at: 5.4, source: 'SALES', type: 'deal.won', result: 'FECHADO · R$ 1.200', value: 1200, project_id: P },
  ] },
  { title: 'Coleta de informações', focus: 'STRATEGIST', dur: 6, caption: 'STRATEGIST transforma a conversa em briefing: público, objetivos, conteúdo e tom.', events: [
    { at: 0.3, source: 'SALES', target: 'STRATEGIST', type: 'message', result: 'Contrato + histórico da conversa', project_id: P },
    { at: 1.0, source: 'STRATEGIST', type: 'project.started', result: 'Projeto Pão Dourado iniciado', project_id: P },
    { at: 1.8, source: 'STRATEGIST', type: 'task.started', result: 'Montando briefing', model: 'claude-opus-5-5', project_id: P },
    { at: 4.2, source: 'STRATEGIST', type: 'task.completed', result: 'Briefing: encomendas online, cardápio, horários, mapa', duration_ms: 2400, project_id: P, resources: { tokens_in: 9800, tokens_out: 2400, cost_usd: 0.09 } },
  ] },
  { title: 'Planejamento do site', focus: 'ARCHITECT', dur: 6, caption: 'ARCHITECT define páginas, componentes e divide o trabalho entre DEVELOPER e VISION.', events: [
    { at: 0.3, source: 'STRATEGIST', target: 'ARCHITECT', type: 'message', result: 'Briefing aprovado', project_id: P },
    { at: 1.0, source: 'ARCHITECT', type: 'task.started', result: 'Sitemap e wireframe', model: 'claude-opus-5-5', project_id: P },
    { at: 3.0, source: 'ARCHITECT', type: 'task.completed', result: 'Home · Cardápio · Encomendas · Contato', duration_ms: 2000, project_id: P },
    { at: 3.8, source: 'ARCHITECT', target: 'DEVELOPER', type: 'message', result: 'Spec técnica + design tokens', project_id: P },
    { at: 4.3, source: 'ARCHITECT', target: 'VISION', type: 'message', result: 'Lista de 14 imagens necessárias', project_id: P },
  ] },
  { title: 'Desenvolvimento', focus: 'DEVELOPER', dur: 8, caption: 'DEVELOPER escreve o código. Cada commit chega do GitHub como impulso real.', events: [
    { at: 0.3, source: 'DEVELOPER', type: 'task.started', result: 'Construindo landing (Astro + Tailwind)', model: 'claude-sonnet-5-5', project_id: P },
    { at: 1.6, source: 'ANTHROPIC', target: 'DEVELOPER', type: 'message', result: 'Geração de componentes', resources: { tokens_in: 42000, tokens_out: 18000, cost_usd: 0.4 } },
    { at: 2.8, source: 'GITHUB', target: 'DEVELOPER', type: 'repo.push', result: '6 commit(s) em sites/pao-dourado@main', project_id: P },
    { at: 4.2, source: 'GITHUB', target: 'DEVELOPER', type: 'repo.push', result: '4 commit(s) em sites/pao-dourado@main', project_id: P },
    { at: 5.6, source: 'GITHUB', target: 'DELIVERY', type: 'ci.completed', result: 'build: success', duration_ms: 48000, project_id: P },
    { at: 6.6, source: 'DEVELOPER', type: 'task.completed', result: 'Versão 1 pronta', duration_ms: 6300, project_id: P },
  ] },
  { title: 'Processamento de imagens', focus: 'VISION', dur: 6, caption: 'VISION trata as fotos do cliente: recorte, cor, compressão e versões responsivas.', events: [
    { at: 0.3, source: 'VISION', type: 'task.started', result: 'Tratando 14 fotos', model: 'gpt-image-2', project_id: P },
    { at: 2.4, source: 'VISION', type: 'task.completed', result: 'WebP/AVIF · −72% de peso', duration_ms: 2100, project_id: P, resources: { api_calls: 14, cost_usd: 0.18 } },
    { at: 3.4, source: 'VISION', target: 'DEVELOPER', type: 'message', result: '14 imagens otimizadas entregues', project_id: P },
  ] },
  { title: 'Revisão', focus: 'REVIEWER', dur: 7, caption: 'REVIEWER testa desempenho, acessibilidade, links e visual. Um problema é encontrado.', events: [
    { at: 0.3, source: 'DEVELOPER', target: 'REVIEWER', type: 'message', result: 'Preview pronto para QA', project_id: P },
    { at: 1.0, source: 'REVIEWER', type: 'task.started', result: 'Lighthouse + testes de acessibilidade', model: 'claude-sonnet-5-5', project_id: P },
    { at: 3.0, source: 'REVIEWER', type: 'task.failed', status: 'error', result: 'Contraste insuficiente no botão “Encomendar”', error: { code: 'A11Y_CONTRAST', message: 'Razão 3.1:1 (mínimo 4.5:1)' }, project_id: P },
    { at: 4.2, source: 'REVIEWER', target: 'REFINER', type: 'message', result: 'Corrigir contraste do CTA', project_id: P },
    { at: 5.4, source: 'REFINER', target: 'REVIEWER', type: 'task.completed', result: 'Contraste 7.2:1 · Lighthouse 98', duration_ms: 900, project_id: P },
  ] },
  { title: 'Solicitação de alterações', focus: 'REFINER', dur: 7, caption: 'O cliente vê o preview e pede ajustes. REFINER implementa sem refazer o projeto.', events: [
    { at: 0.3, source: 'DELIVERY', target: 'WHATSAPP', type: 'message', result: 'Link de preview enviado ao cliente', project_id: P },
    { at: 1.6, source: 'WHATSAPP', target: 'SALES', type: 'revision.requested', result: 'Trocar foto de capa + botão do iFood', project_id: P },
    { at: 2.4, source: 'SALES', target: 'REFINER', type: 'message', result: '2 alterações', project_id: P },
    { at: 3.0, source: 'REFINER', type: 'task.started', result: 'Aplicando alterações', model: 'claude-sonnet-5-5', project_id: P },
    { at: 5.0, source: 'REFINER', type: 'task.completed', result: '2/2 alterações aplicadas', duration_ms: 1900, project_id: P },
    { at: 5.6, source: 'REFINER', target: 'REVIEWER', type: 'message', result: 'Revalidar', project_id: P },
  ] },
  { title: 'Entrega final', focus: 'DELIVERY', dur: 7, caption: 'Publicar é irreversível para o cliente: DELIVERY pede aprovação, publica e apresenta.', events: [
    { at: 0.3, source: 'REVIEWER', target: 'DELIVERY', type: 'message', result: 'QA aprovado', project_id: P },
    { at: 1.0, source: 'DELIVERY', target: 'OPERATOR', type: 'approval.requested', status: 'pending', result: 'Publicar em paodourado.com.br (fictício)', project_id: P, data: { action: 'publish' } },
    { at: 2.6, source: 'OPERATOR', target: 'DELIVERY', type: 'approval.decided', result: 'publish: APROVADO', project_id: P },
    { at: 3.4, source: 'GITHUB', target: 'DELIVERY', type: 'deploy.status', result: 'Deploy success (production)', project_id: P },
    { at: 4.6, source: 'DELIVERY', type: 'site.delivered', result: 'Site no ar · cliente notificado', project_id: P },
  ] },
  { title: 'Registro financeiro', focus: 'DELIVERY', dur: 7, zoom: 4.6, caption: 'Pagamento, custos reais de IA/infra e lucro do projeto entram no BUSINESS INTELLIGENCE.', events: [
    { at: 0.4, source: 'KIWIFY', target: 'DELIVERY', type: 'payment.received', result: 'Pagamento confirmado · R$ 1.200', value: 1200, project_id: P },
    { at: 1.4, source: 'DELIVERY', type: 'cost.incurred', result: 'Domínio + hospedagem (1º ano)', value: 40, project_id: P },
    { at: 2.0, source: 'DELIVERY', type: 'cost.incurred', result: 'APIs de IA do projeto', value: 4.3, project_id: P },
    { at: 3.0, source: 'DELIVERY', target: 'CORE', type: 'message', result: 'Lucro do projeto: R$ 1.155,70', project_id: P },
    { at: 4.2, source: 'GUARDIAN', target: 'CORE', type: 'diagnostic', result: 'Gargalo: REVIEWER (1 retrabalho). Sugestão: checar contraste no DEVELOPER.' },
    { at: 5.2, source: 'CORE', type: 'task.completed', result: 'Jornada concluída em 9 dias (simulado)', project_id: P },
  ] },
];

const DEMO_MODELS: Record<string, string> = { CORE: 'claude-opus-5-5', SCOUT: 'claude-haiku-5-5', OUTREACH: 'claude-sonnet-5-5', SALES: 'claude-sonnet-5-5', STRATEGIST: 'claude-opus-5-5', ARCHITECT: 'claude-opus-5-5', DEVELOPER: 'claude-sonnet-5-5', VISION: 'gpt-image-2', REVIEWER: 'claude-sonnet-5-5', REFINER: 'claude-sonnet-5-5', DELIVERY: 'claude-haiku-5-5', GUARDIAN: 'regras + claude-haiku-5-5' };
const DEMO_TOOLS: Record<string, string[]> = { CORE: ['fila de prioridades', 'roteador'], SCOUT: ['Google Maps API', 'scraper'], OUTREACH: ['WhatsApp Cloud API'], SALES: ['WhatsApp Cloud API', 'CRM'], STRATEGIST: ['briefing'], ARCHITECT: ['templates', 'design tokens'], DEVELOPER: ['GitHub', 'Astro', 'Tailwind'], VISION: ['gerador de imagens', 'sharp'], REVIEWER: ['Lighthouse', 'axe-core'], REFINER: ['GitHub'], DELIVERY: ['Hospedagem', 'Pagamentos'], GUARDIAN: ['watchdog', 'retry/backoff'] };

export const totalDuration = () => STEPS.reduce((a, s) => a + s.dur, 0);

let raf = 0; let last = 0; let stepTime = 0; let fired = new Set<number>(); let hbTimer = 0; let seq = 0;

function mkEvent(e: Ev): NCEvent {
  return {
    schema: 'nc.event/1', id: `demo-${++seq}-${Math.random().toString(36).slice(2, 7)}`, ts: new Date().toISOString(), demo: true,
    source: e.source, target: e.target ?? null, type: e.type, status: e.status ?? (e.type.endsWith('failed') ? 'error' : 'ok'),
    duration_ms: e.duration_ms ?? null, project_id: e.project_id ?? null, result: e.result ?? null, error: e.error ?? null,
    resources: e.resources ?? {}, model: e.model ?? null, value: e.value ?? null, data: e.data,
  };
}

function demoAgents(step: number, events: NCEvent[]): AgentInfo[] {
  const focus = STEPS[step]?.focus;
  const recent = events.slice(-40);
  return AGENTS.map((a) => {
    const mine = events.filter((e) => e.source === a.id);
    const errs = mine.filter((e) => e.status === 'error').length;
    const lastTask = [...mine].reverse().find((e) => e.type === 'task.started' || e.type === 'task.completed' || e.type === 'task.failed');
    const busy = a.id === focus || (lastTask?.type === 'task.started');
    const peers = new Map<string, { id: string; dir: 'in' | 'out'; n: number }>();
    for (const e of recent) {
      if (e.source === a.id && e.target) { const k = e.target + 'o'; peers.set(k, { id: e.target, dir: 'out', n: (peers.get(k)?.n ?? 0) + 1 }); }
      if (e.target === a.id) { const k = e.source + 'i'; peers.set(k, { id: e.source, dir: 'in', n: (peers.get(k)?.n ?? 0) + 1 }); }
    }
    const res = mine.reduce((acc, e) => ({ tokens: acc.tokens + (e.resources.tokens_in ?? 0) + (e.resources.tokens_out ?? 0), cost_usd: acc.cost_usd + (e.resources.cost_usd ?? 0), api_calls: acc.api_calls + (e.resources.api_calls ?? 0) }), { tokens: 0, cost_usd: 0, api_calls: 0 });
    const durs = mine.filter((e) => e.duration_ms).map((e) => e.duration_ms!);
    const nextStep = STEPS.slice(step + 1).find((s) => s.focus === a.id);
    return {
      id: a.id, role: a.role, links: a.links, state: a.id === 'GUARDIAN' ? 'busy' : busy ? 'busy' : 'idle',
      last_seen: new Date().toISOString(),
      current_task: busy ? (lastTask?.type === 'task.started' ? lastTask.result : STEPS[step].title) : a.id === 'GUARDIAN' ? 'Vigiando heartbeats' : null,
      next_actions: nextStep ? [nextStep.title] : [], tools: DEMO_TOOLS[a.id] ?? [], model: DEMO_MODELS[a.id] ?? null,
      cpu: busy ? 38 + (a.id.length * 7) % 30 : 4, mem_mb: 120 + (a.id.length * 37) % 200, queue: busy ? 1 : 0,
      kpi: { events24h: mine.length, errors24h: errs, errorRate: mine.length ? errs / mine.length : 0, avgDurationMs: durs.length ? durs.reduce((x, y) => x + y, 0) / durs.length : null, ...res },
      peers: [...peers.values()],
    };
  });
}

export function computeMetrics(events: NCEvent[]): Metrics {
  const c = (t: string) => events.filter((e) => e.type === t).length;
  const s = (t: string) => events.filter((e) => e.type === t).reduce((a, e) => a + (e.value ?? 0), 0);
  const contacted = c('lead.contacted'); const won = c('deal.won');
  const started = new Set(events.filter((e) => e.type === 'project.started').map((e) => e.project_id));
  const delivered = new Set(events.filter((e) => e.type === 'site.delivered').map((e) => e.project_id));
  const revenue = s('payment.received'); const costs = s('cost.incurred');
  const negotiating = new Set(events.filter((e) => e.type === 'deal.negotiating').map((e) => e.project_id));
  for (const e of events) if (e.type === 'deal.won' || e.type === 'deal.lost') negotiating.delete(e.project_id);
  const day = new Date().toISOString().slice(0, 10);
  const series = ['lead.found', 'lead.contacted', 'deal.won', 'site.delivered', 'payment.received', 'cost.incurred'].map((t) => ({ d: day, type: t, n: c(t), v: s(t) }));
  return {
    days: 30, hasData: events.length > 0, totalEvents: events.length,
    leadsFound: c('lead.found'), leadsContacted: contacted, replies: c('reply.received'), negotiating: negotiating.size, dealsWon: won, dealsLost: c('deal.lost'),
    conversionRate: contacted ? won / contacted : null, projectsInProgress: [...started].filter((p) => !delivered.has(p)).length, sitesDelivered: c('site.delivered'),
    revenue, costs, aiCostUsd: events.reduce((a, e) => a + (e.resources.cost_usd ?? 0), 0), profit: revenue - costs,
    avgProjectMs: delivered.size ? 9 * 864e5 : null, series,
  };
}

function demoHealth(events: NCEvent[]): Health {
  const errs = events.filter((e) => e.status === 'error').length;
  const ints = [['github', 'GitHub'], ['whatsapp_cloud', 'WhatsApp Cloud API'], ['anthropic', 'Anthropic (Claude)'], ['n8n', 'n8n'], ['http_health', 'Monitor HTTP']];
  return {
    server: { startedAt: new Date(Date.now() - 864e5 * 3).toISOString(), uptimeSec: 259200, rssMb: 74, heapMb: 22, ingested: events.length, rejected: 0, sseClients: 1, lastWatch: new Date().toISOString(), node: 'demo' },
    events1h: events.length, errors1h: errs, errorRate1h: events.length ? errs / events.length : 0,
    agents: { total: 12, online: 12, offline: 0, notConnected: 0 },
    integrations: ints.map(([type, name], i) => ({ id: `demo-${type}`, name, type, status: 'online', latency_ms: [142, 230, 310, 18, 95][i], last_test: new Date().toISOString(), last_error: null, retries: 0, next_retry: null })),
    recoveries24h: 0, incidents: events.filter((e) => e.status === 'error').slice(-10), perMinute: [],
  };
}

function sync() {
  const { demo, demoCtl } = getState();
  patchSource('demo', {
    agents: demoAgents(demoCtl.step, demo.events), metrics: computeMetrics(demo.events), health: demoHealth(demo.events),
    commands: demo.events.filter((e) => e.type === 'approval.requested').map((e) => {
      const decided = demo.events.some((d) => d.type === 'approval.decided' && d.target === e.source && d.project_id === e.project_id && d.ts >= e.ts);
      return { id: e.id, ts: e.ts, target: e.source, action: String(e.data?.action ?? 'approval'), params: '{}', status: decided ? 'queued' : 'pending_approval', requires_approval: 1, reason: e.result ?? '', origin: e.source, updated: e.ts };
    }),
    diagnostics: [{ level: 'info', title: 'Modo demonstração', detail: 'Todos os dados desta tela são simulados e não representam a operação real.' }],
  });
}

function fire(e: Ev, silent: boolean) {
  const ev = mkEvent(e);
  if (silent) {
    const { demo } = getState();
    patchSource('demo', { events: [...demo.events, ev] });
  } else pushEvent(ev, 'demo');
}

function enterStep(i: number, animateCam = true) {
  const s = STEPS[i];
  stepTime = 0; fired = new Set();
  setState((st) => ({ demoCtl: { ...st.demoCtl, step: i, stepProgress: 0, finished: false }, selected: s.focus }));
  if (animateCam) flyTo(s.focus, { distance: s.zoom ?? 3.3, duration: 2.0 });
  sync();
}

function tick(now: number) {
  raf = requestAnimationFrame(tick);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const { demoCtl } = getState();
  if (!demoCtl.playing) return;
  stepTime += dt * demoCtl.speed;
  const s = STEPS[demoCtl.step];
  s.events.forEach((e, k) => { if (!fired.has(k) && stepTime >= e.at) { fired.add(k); fire(e, false); sync(); } });
  setState((st) => ({ demoCtl: { ...st.demoCtl, stepProgress: Math.min(1, stepTime / s.dur) } }));
  if (stepTime >= s.dur) {
    if (demoCtl.step < STEPS.length - 1) enterStep(demoCtl.step + 1);
    else { setState((st) => ({ demoCtl: { ...st.demoCtl, playing: false, finished: true } })); flyTo(null, { distance: 4.8, duration: 3 }); }
  }
}

// Heartbeats simulados dos agentes para o GUARDIAN (só durante a demo).
function heartbeats() {
  const { demoCtl } = getState();
  if (demoCtl.active && demoCtl.playing) {
    const a = AGENTS[Math.floor(Math.random() * (AGENTS.length - 1))];
    if (a.id !== 'GUARDIAN') fire({ at: 0, source: a.id, target: 'GUARDIAN', type: 'heartbeat', result: 'ok' }, false);
  }
  hbTimer = window.setTimeout(heartbeats, 1400 / Math.max(0.5, getState().demoCtl.speed));
}

export const demo = {
  start() {
    resetDemoSource(); seq = 0;
    setState({ mode: 'demo', view: 'neural', demoCtl: { active: true, playing: true, speed: getState().demoCtl.speed || 1, step: 0, stepProgress: 0, finished: false } });
    cancelAnimationFrame(raf); clearTimeout(hbTimer);
    last = performance.now(); raf = requestAnimationFrame(tick); heartbeats();
    enterStep(0);
  },
  stop() {
    cancelAnimationFrame(raf); clearTimeout(hbTimer);
    setState({ mode: 'live', selected: null, demoCtl: { ...getState().demoCtl, active: false, playing: false } });
    resetDemoSource();
    flyTo(null, { duration: 1.6 });
  },
  toggle() { setState((s) => ({ demoCtl: { ...s.demoCtl, playing: !s.demoCtl.playing } })); if (getState().demoCtl.finished) demo.start(); },
  speed(x: number) { setState((s) => ({ demoCtl: { ...s.demoCtl, speed: x } })); },
  goto(i: number) {
    i = Math.max(0, Math.min(STEPS.length - 1, i));
    // reconstrói o estado das etapas anteriores sem animação, para os contadores ficarem coerentes
    resetDemoSource(); seq = 0;
    for (let k = 0; k < i; k++) for (const e of STEPS[k].events) fire(e, true);
    enterStep(i);
  },
  next() { demo.goto(getState().demoCtl.step + 1); },
  prev() { demo.goto(getState().demoCtl.step - 1); },
  restart() { demo.start(); },
};
