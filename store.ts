import { useSyncExternalStore } from 'react';
import type { AgentInfo, CatalogItem, Command, Diagnostic, Health, Integration, Metrics, NCEvent } from './types';
import { emptyAgents } from './agents';

export type ViewId = 'neural' | 'network' | 'flow' | 'comms' | 'bi' | 'health' | 'command' | 'connect';
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type Conn = 'idle' | 'connecting' | 'online' | 'offline' | 'unauthorized';

export interface SourceData {
  agents: AgentInfo[];
  events: NCEvent[];
  metrics: Metrics | null;
  health: Health | null;
  integrations: Integration[];
  commands: Command[];
  diagnostics: Diagnostic[];
}

export interface DemoState {
  active: boolean; playing: boolean; speed: number; step: number; stepProgress: number; finished: boolean;
}

export interface Settings { quality: Quality; autoRotate: boolean; reducedMotion: boolean; labels: boolean }

export interface AppState {
  mode: 'live' | 'demo';
  view: ViewId;
  selected: string | null;
  settings: Settings;
  token: string | null;
  apiBase: string;
  conn: Conn;
  connError: string | null;
  catalog: CatalogItem[];
  live: SourceData;
  demo: SourceData;
  demoCtl: DemoState;
}

const emptySource = (): SourceData => ({ agents: emptyAgents(), events: [], metrics: null, health: null, integrations: [], commands: [], diagnostics: [] });

const saved = (() => { try { return JSON.parse(localStorage.getItem('nc.settings') || '{}'); } catch { return {}; } })();
const prefersReduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const lowEnd = typeof navigator !== 'undefined' && ((navigator.hardwareConcurrency || 8) <= 4 || /Mobi|Android/i.test(navigator.userAgent));

let state: AppState = {
  mode: 'live',
  view: 'neural',
  selected: null,
  settings: { quality: lowEnd ? 'low' : 'high', autoRotate: true, reducedMotion: prefersReduced, labels: true, ...saved },
  token: sessionStorage.getItem('nc.token') || localStorage.getItem('nc.token'),
  apiBase: localStorage.getItem('nc.api') || '',
  conn: 'idle',
  connError: null,
  catalog: [],
  live: emptySource(),
  demo: emptySource(),
  demoCtl: { active: false, playing: false, speed: 1, step: 0, stepProgress: 0, finished: false },
};

const subs = new Set<() => void>();
export const getState = () => state;
export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  if (p.settings) localStorage.setItem('nc.settings', JSON.stringify(state.settings));
  subs.forEach((f) => f());
}
export function patchSource(mode: 'live' | 'demo', p: Partial<SourceData>) {
  setState((s) => ({ [mode]: { ...s[mode], ...p } } as Partial<AppState>));
}
export function useStore<T>(sel: (s: AppState) => T): T {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => sel(state));
}
export const useSource = () => useStore((s) => (s.mode === 'demo' ? s.demo : s.live));

// Barramento de eventos → animações (impulsos neurais, contadores…)
type EvListener = (ev: NCEvent, mode: 'live' | 'demo') => void;
const evSubs = new Set<EvListener>();
export const onEvent = (fn: EvListener) => { evSubs.add(fn); return () => { evSubs.delete(fn); }; };

const MAX_EVENTS = 600;
export function pushEvent(ev: NCEvent, mode: 'live' | 'demo') {
  const src = state[mode];
  if (src.events.some((e) => e.id === ev.id)) return;
  const events = src.events.length >= MAX_EVENTS ? [...src.events.slice(-MAX_EVENTS + 1), ev] : [...src.events, ev];
  patchSource(mode, { events });
  evSubs.forEach((f) => f(ev, mode));
}

// Camera: pedidos de voo para a região de um agente (usado pela demo e pela seleção)
type CamListener = (target: string | null, opts?: { distance?: number; duration?: number }) => void;
const camSubs = new Set<CamListener>();
export const onCamera = (fn: CamListener) => { camSubs.add(fn); return () => { camSubs.delete(fn); }; };
export const flyTo = (target: string | null, opts?: { distance?: number; duration?: number }) => camSubs.forEach((f) => f(target, opts));

export function resetDemoSource() { setState({ demo: emptySource() }); }
