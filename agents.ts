import type { AgentInfo } from './types';

export interface AgentMeta {
  id: string;
  label: string;
  role: string;
  region: string;
  pos: [number, number, number]; // posição no espaço do cérebro (x: esquerda/direita, y: altura, z: frente)
  color: string;
  stage: number; // posição no pipeline (LIVE FLOW); -1 = transversal
  links: string[];
}

// Paleta restrita ao espectro ciano/azul/branco para manter a identidade holográfica.
export const AGENTS: AgentMeta[] = [
  { id: 'CORE', label: 'Núcleo central', region: 'Córtex pré-frontal', role: 'Inteligência central: coordena todos os agentes, prioriza filas e decide o roteamento.', pos: [0, 0.32, 1.12], color: '#e8fbff', stage: -1, links: ['SCOUT', 'OUTREACH', 'SALES', 'STRATEGIST', 'ARCHITECT', 'DEVELOPER', 'VISION', 'REVIEWER', 'REFINER', 'DELIVERY', 'GUARDIAN'] },
  { id: 'SCOUT', label: 'Prospecção', region: 'Lobo parietal posterior E', role: 'Encontra e pontua potenciais clientes.', pos: [-0.52, 0.62, -0.62], color: '#38e1ff', stage: 0, links: ['OUTREACH', 'CORE'] },
  { id: 'OUTREACH', label: 'Primeiro contato', region: 'Área de Broca', role: 'Comunicação inicial com clientes por canais oficiais.', pos: [-0.72, 0.08, 0.62], color: '#4fc3ff', stage: 1, links: ['SALES', 'SCOUT'] },
  { id: 'SALES', label: 'Vendas', region: 'Lobo temporal E', role: 'Atendimento, qualificação, negociação e conversão.', pos: [-0.9, -0.26, -0.08], color: '#22d3ee', stage: 2, links: ['STRATEGIST', 'OUTREACH', 'CORE'] },
  { id: 'STRATEGIST', label: 'Estratégia', region: 'Córtex frontal D', role: 'Entende as necessidades do cliente e gera o briefing.', pos: [0.6, 0.52, 0.68], color: '#7dd3fc', stage: 3, links: ['ARCHITECT', 'SALES'] },
  { id: 'ARCHITECT', label: 'Arquitetura', region: 'Córtex pré-motor D', role: 'Planeja estrutura, páginas, conteúdo e stack do site.', pos: [0.46, 0.84, 0.12], color: '#60a5fa', stage: 4, links: ['DEVELOPER', 'VISION', 'STRATEGIST'] },
  { id: 'DEVELOPER', label: 'Desenvolvimento', region: 'Córtex motor E', role: 'Desenvolve o site/landing page.', pos: [-0.46, 0.84, 0.12], color: '#00e5ff', stage: 5, links: ['REVIEWER', 'VISION', 'ARCHITECT'] },
  { id: 'VISION', label: 'Imagens', region: 'Córtex visual (occipital)', role: 'Gera, trata e otimiza imagens.', pos: [0, 0.22, -1.18], color: '#a5f3fc', stage: 6, links: ['DEVELOPER', 'REVIEWER'] },
  { id: 'REVIEWER', label: 'Revisão / QA', region: 'Lobo parietal posterior D', role: 'Revisão técnica, visual e funcional.', pos: [0.52, 0.62, -0.62], color: '#93c5fd', stage: 7, links: ['REFINER', 'DELIVERY', 'DEVELOPER'] },
  { id: 'REFINER', label: 'Ajustes', region: 'Lobo temporal D', role: 'Implementa alterações solicitadas.', pos: [0.9, -0.26, -0.08], color: '#67e8f9', stage: 8, links: ['REVIEWER', 'DELIVERY'] },
  { id: 'DELIVERY', label: 'Entrega', region: 'Cerebelo', role: 'Apresenta, publica e entrega; registra o financeiro.', pos: [0, -0.56, -0.92], color: '#bae6fd', stage: 9, links: ['SALES', 'CORE'] },
  { id: 'GUARDIAN', label: 'Guardião', region: 'Tronco encefálico', role: 'Monitoramento, diagnóstico e recuperação de falhas.', pos: [0, -0.95, -0.38], color: '#f0f9ff', stage: -1, links: ['CORE'] },
];

export const AGENT_INDEX = new Map(AGENTS.map((a, i) => [a.id, i]));
export const agentMeta = (id: string | null | undefined) => (id ? AGENTS.find((a) => a.id === id) : undefined);

export const STATE_LABEL: Record<string, string> = {
  busy: 'EM OPERAÇÃO', idle: 'EM ESPERA', paused: 'PAUSADO', error: 'COM FALHA', offline: 'OFFLINE', not_connected: 'NÃO CONECTADO',
};
export const STATE_LEVEL: Record<string, number> = { busy: 0.75, idle: 0.32, paused: 0.12, error: 0.55, offline: 0.04, not_connected: 0 };

export function emptyAgents(): AgentInfo[] {
  return AGENTS.map((a) => ({
    id: a.id, role: a.role, links: a.links, state: 'not_connected', last_seen: null, current_task: null, next_actions: [], tools: [], model: null,
    cpu: null, mem_mb: null, queue: null, kpi: { events24h: 0, errors24h: 0, errorRate: 0, avgDurationMs: null, tokens: 0, cost_usd: 0, api_calls: 0 }, peers: [],
  }));
}

// Nós externos (NETWORK VIEW) — derivados de fontes de evento reais
export const EXTERNAL_NODES: Record<string, { label: string; kind: 'api' | 'tool' | 'db' | 'service' | 'human' }> = {
  GITHUB: { label: 'GitHub', kind: 'tool' }, N8N: { label: 'n8n', kind: 'tool' }, WHATSAPP: { label: 'WhatsApp Cloud', kind: 'service' },
  WEBHOOK: { label: 'Webhooks', kind: 'api' }, ANTHROPIC: { label: 'Claude API', kind: 'api' }, OPENAI: { label: 'OpenAI API', kind: 'api' },
  TELEGRAM: { label: 'Telegram', kind: 'service' }, SUPABASE: { label: 'Supabase', kind: 'db' }, MONITOR: { label: 'Monitor HTTP', kind: 'service' },
  OPERATOR: { label: 'Operador (você)', kind: 'human' }, CONNECT: { label: 'CONNECT', kind: 'api' }, SQLITE: { label: 'SQLite (eventos)', kind: 'db' },
  GOOGLE_MAPS: { label: 'Google Maps', kind: 'api' }, KIWIFY: { label: 'Pagamentos', kind: 'service' }, VERCEL: { label: 'Hospedagem', kind: 'service' },
};
