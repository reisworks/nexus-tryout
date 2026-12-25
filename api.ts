import { getState, patchSource, pushEvent, setState } from './store';
import type { AgentInfo, NCEvent } from './types';

export class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const { apiBase, token } = getState();
  const res = await fetch(apiBase + path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? ''}` },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { setState({ conn: 'unauthorized' }); throw new ApiError(401, 'Token inválido'); }
  if (!res.ok) throw new ApiError(res.status, data.error || `HTTP ${res.status}`);
  return data as T;
}

let es: EventSource | null = null;
let refreshTimer: number | undefined;
let retry = 0;

export async function refreshAll() {
  const results = await Promise.allSettled([
    api('/api/agents'), api('/api/metrics'), api('/api/health'), api('/api/connect'), api('/api/commands'), api('/api/diagnostics'),
  ]);
  const v = (i: number) => (results[i].status === 'fulfilled' ? (results[i] as PromiseFulfilledResult<any>).value : null);
  patchSource('live', {
    ...(v(0) && { agents: v(0).agents }), ...(v(1) && { metrics: v(1) }), ...(v(2) && { health: v(2) }),
    ...(v(3) && { integrations: v(3).integrations }), ...(v(4) && { commands: v(4).commands }), ...(v(5) && { diagnostics: v(5).items }),
  });
}

let debounce: number | undefined;
const softRefresh = () => { clearTimeout(debounce); debounce = window.setTimeout(() => refreshAll().catch(() => {}), 1200); };

export async function connectLive() {
  disconnectLive();
  const { token, apiBase } = getState();
  if (!token) { setState({ conn: 'unauthorized' }); return; }
  setState({ conn: 'connecting', connError: null });
  try {
    await api('/api/session');
    const [{ events }, { catalog }] = await Promise.all([api<{ events: NCEvent[] }>('/api/events?limit=400'), api('/api/connect/catalog')]);
    patchSource('live', { events });
    setState({ catalog });
    await refreshAll();
  } catch (e: any) {
    if (e.status === 401) return;
    setState({ conn: 'offline', connError: e.message === 'Failed to fetch' ? 'Servidor NEURAL CORE inacessível' : e.message });
    scheduleReconnect();
    return;
  }
  es = new EventSource(`${apiBase}/api/stream?token=${encodeURIComponent(token)}`);
  es.addEventListener('hello', () => { retry = 0; setState({ conn: 'online', connError: null }); });
  es.addEventListener('event', (m) => {
    const ev = JSON.parse((m as MessageEvent).data) as NCEvent;
    pushEvent(ev, 'live');
    if (ev.type !== 'heartbeat') softRefresh();
  });
  es.addEventListener('agents', (m) => patchSource('live', { agents: JSON.parse((m as MessageEvent).data) as AgentInfo[] }));
  es.addEventListener('command', softRefresh);
  es.addEventListener('integration', softRefresh);
  es.onerror = () => { setState({ conn: 'offline', connError: 'Conexão em tempo real perdida — reconectando…' }); es?.close(); es = null; scheduleReconnect(); };
  refreshTimer = window.setInterval(() => refreshAll().catch(() => {}), 15000);
}

function scheduleReconnect() {
  const delay = Math.min(1000 * 2 ** retry++, 30000);
  window.setTimeout(() => { if (getState().conn !== 'online' && getState().token) connectLive(); }, delay);
}

export function disconnectLive() {
  es?.close(); es = null; clearInterval(refreshTimer);
}

export function login(token: string, remember: boolean, apiBase?: string) {
  if (apiBase !== undefined) { localStorage.setItem('nc.api', apiBase); setState({ apiBase }); }
  (remember ? localStorage : sessionStorage).setItem('nc.token', token);
  setState({ token });
  connectLive();
}
export function logout() {
  localStorage.removeItem('nc.token'); sessionStorage.removeItem('nc.token');
  disconnectLive(); setState({ token: null, conn: 'unauthorized' });
}
