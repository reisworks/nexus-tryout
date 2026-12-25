export type Status = 'ok' | 'running' | 'pending' | 'retry' | 'error';

/** Padrão universal nc.event/1 (espelha server/lib/events.js) */
export interface NCEvent {
  schema?: 'nc.event/1';
  id: string;
  seq?: number;
  ts: string;
  source: string;
  target: string | null;
  type: string;
  status: Status;
  duration_ms: number | null;
  project_id: string | null;
  result: string | null;
  error: { code?: string; message: string } | null;
  resources: { tokens_in?: number; tokens_out?: number; cost_usd?: number; cpu_ms?: number; mem_mb?: number; api_calls?: number };
  model: string | null;
  value: number | null;
  data?: Record<string, unknown>;
  demo?: boolean;
}

export type AgentState = 'busy' | 'idle' | 'paused' | 'error' | 'offline' | 'not_connected';

export interface AgentInfo {
  id: string;
  role: string;
  links: string[];
  state: AgentState;
  last_seen: string | null;
  current_task: string | null;
  next_actions: string[];
  tools: string[];
  model: string | null;
  cpu: number | null;
  mem_mb: number | null;
  queue: number | null;
  kpi: { events24h: number; errors24h: number; errorRate: number; avgDurationMs: number | null; tokens: number; cost_usd: number; api_calls: number };
  peers: { id: string; dir: 'in' | 'out'; n: number }[];
}

export interface AgentDetail extends AgentInfo {
  history: NCEvent[];
  errors: NCEvent[];
  commands: Command[];
}

export interface Metrics {
  days: number; hasData: boolean; totalEvents: number;
  leadsFound: number; leadsContacted: number; replies: number; negotiating: number; dealsWon: number; dealsLost: number;
  conversionRate: number | null; projectsInProgress: number; sitesDelivered: number;
  revenue: number; costs: number; aiCostUsd: number; profit: number; avgProjectMs: number | null;
  series: { d: string; type: string; n: number; v: number }[];
}

export interface Integration {
  id: string; type: string; name: string; enabled: boolean;
  status: 'online' | 'offline' | 'processing' | 'awaiting_config' | 'failed' | 'recovering';
  config: Record<string, string>; secrets: Record<string, string>;
  last_test: string | null; last_error: string | null; latency_ms: number | null; retries: number; next_retry: string | null;
  inbound_path: string | null; missing: string[];
}

export interface CatalogItem {
  type: string; name: string; category: string; cost: string; description: string; inbound: boolean;
  fields: { key: string; label: string; secret?: boolean; required?: boolean; placeholder?: string }[];
  permissions: string[]; instructions: string[];
}

export interface Command {
  id: string; ts: string; target: string; action: string; params: string; status: string;
  requires_approval: number; reason: string; origin: string; updated: string;
}

export interface Health {
  server: { startedAt: string; uptimeSec: number; rssMb: number; heapMb: number; ingested: number; rejected: number; sseClients: number; lastWatch: string | null; node: string };
  events1h: number; errors1h: number; errorRate1h: number;
  agents: { total: number; online: number; offline: number; notConnected: number };
  integrations: { id: string; name: string; type: string; status: string; latency_ms: number | null; last_test: string | null; last_error: string | null; retries: number; next_retry: string | null }[];
  recoveries24h: number; incidents: NCEvent[]; perMinute: { m: string; n: number; e: number }[];
}

export interface Diagnostic { level: 'info' | 'warn' | 'error'; agent?: string; title: string; detail: string }
