import { lazy, Suspense, useEffect, useState } from 'react';
import { BrainStage } from './components/BrainStage';
import { DemoOverlay } from './components/DemoOverlay';
import { connectLive, login, logout } from './lib/api';
import { demo } from './lib/demo';
import { setState, useStore, type Quality, type ViewId } from './lib/store';
import { NeuralView } from './views/NeuralView';

const NetworkView = lazy(() => import('./views/NetworkView').then((m) => ({ default: m.NetworkView })));
const LiveFlow = lazy(() => import('./views/LiveFlow').then((m) => ({ default: m.LiveFlow })));
const Comms = lazy(() => import('./views/Comms').then((m) => ({ default: m.Comms })));
const BI = lazy(() => import('./views/BI').then((m) => ({ default: m.BI })));
const Health = lazy(() => import('./views/Health').then((m) => ({ default: m.Health })));
const Command = lazy(() => import('./views/Command').then((m) => ({ default: m.Command })));
const Connect = lazy(() => import('./views/Connect').then((m) => ({ default: m.Connect })));

const NAV: { id: ViewId; label: string; glyph: string }[] = [
  { id: 'neural', label: 'NEURAL VIEW', glyph: '◉' },
  { id: 'network', label: 'NETWORK VIEW', glyph: '⬡' },
  { id: 'flow', label: 'LIVE FLOW', glyph: '⇶' },
  { id: 'comms', label: 'COMMUNICATION', glyph: '≋' },
  { id: 'bi', label: 'BUSINESS INTEL', glyph: '◭' },
  { id: 'health', label: 'SYSTEM HEALTH', glyph: '✚' },
  { id: 'command', label: 'COMMAND CENTER', glyph: '⌘' },
  { id: 'connect', label: 'CONNECT', glyph: '⟁' },
];

function Clock() {
  const [t, setT] = useState(new Date());
  useEffect(() => { const i = setInterval(() => setT(new Date()), 1000); return () => clearInterval(i); }, []);
  return <span className="clock num">{t.toLocaleTimeString('pt-BR')}</span>;
}

function Access() {
  const conn = useStore((s) => s.conn);
  const err = useStore((s) => s.connError);
  const apiBase = useStore((s) => s.apiBase);
  const [tok, setTok] = useState('');
  const [base, setBase] = useState(apiBase);
  const [remember, setRemember] = useState(false);
  const [adv, setAdv] = useState(!!apiBase);
  return (
    <div className="access">
      <div className="ac-logo"><span>NEURAL</span><b>CORE</b></div>
      <p className="ac-sub">AI COMMAND CENTER · PROJETO FÁBRICA DE DINHEIRO</p>
      <form onSubmit={(e) => { e.preventDefault(); if (tok.trim()) login(tok.trim(), remember, adv ? base.trim().replace(/\/$/, '') : ''); }}>
        <label>Token do operador<input type="password" value={tok} onChange={(e) => setTok(e.target.value)} placeholder="impresso no terminal ao iniciar o servidor" autoFocus autoComplete="current-password" /></label>
        {adv && <label>Endereço do servidor<input value={base} onChange={(e) => setBase(e.target.value)} placeholder="http://localhost:7777" /></label>}
        <label className="chk"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> lembrar neste dispositivo</label>
        {conn === 'unauthorized' && tok === '' && err == null ? null : conn === 'unauthorized' ? <p className="err-t">Token recusado.</p> : null}
        {conn === 'offline' && <p className="err-t">{err}</p>}
        <div className="row">
          <button className="btn primary">Entrar no modo real</button>
          <button type="button" className="btn" onClick={() => demo.start()}>▶ DEMO EXPERIENCE</button>
        </div>
        <button type="button" className="link-btn" onClick={() => setAdv(!adv)}>{adv ? 'usar este mesmo endereço' : 'servidor em outro endereço?'}</button>
      </form>
    </div>
  );
}

function Settings({ onClose }: { onClose: () => void }) {
  const s = useStore((x) => x.settings);
  const set = (p: Partial<typeof s>) => setState({ settings: { ...s, ...p } });
  return (
    <div className="settings" role="dialog" aria-label="Configurações">
      <h4>Qualidade gráfica</h4>
      <div className="seg">{(['low', 'medium', 'high', 'ultra'] as Quality[]).map((q) => <button key={q} className={s.quality === q ? 'on' : ''} onClick={() => set({ quality: q })}>{{ low: 'Baixa', medium: 'Média', high: 'Alta', ultra: 'Ultra' }[q]}</button>)}</div>
      <label className="chk"><input type="checkbox" checked={s.autoRotate} onChange={(e) => set({ autoRotate: e.target.checked })} /> rotação automática</label>
      <label className="chk"><input type="checkbox" checked={s.labels} onChange={(e) => set({ labels: e.target.checked })} /> rótulos das regiões</label>
      <label className="chk"><input type="checkbox" checked={s.reducedMotion} onChange={(e) => set({ reducedMotion: e.target.checked })} /> reduzir movimento</label>
      <button className="btn sm" onClick={() => { logout(); onClose(); }}>Sair (esquecer token)</button>
    </div>
  );
}

export default function App() {
  const view = useStore((s) => s.view);
  const mode = useStore((s) => s.mode);
  const conn = useStore((s) => s.conn);
  const token = useStore((s) => s.token);
  const demoActive = useStore((s) => s.demoCtl.active);
  const pending = useStore((s) => (s.mode === 'demo' ? s.demo : s.live).commands.filter((c) => c.status === 'pending_approval').length);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fs, setFs] = useState(false);

  useEffect(() => { if (token) connectLive(); else setState({ conn: 'unauthorized' }); }, []);
  useEffect(() => {
    const onFs = () => setFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      const n = Number(e.key); if (n >= 1 && n <= NAV.length) setState({ view: NAV[n - 1].id });
      if (e.key === 'f' || e.key === 'F') toggleFs();
      if (e.key === 'Escape' && !document.fullscreenElement) setState({ selected: null });
    };
    window.addEventListener('keydown', k);
    return () => { document.removeEventListener('fullscreenchange', onFs); window.removeEventListener('keydown', k); };
  }, []);
  const toggleFs = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()).catch?.(() => {});

  const showAccess = mode === 'live' && (conn === 'unauthorized' || (conn === 'offline' && !token));
  const Body = { neural: NeuralView, network: NetworkView, flow: LiveFlow, comms: Comms, bi: BI, health: Health, command: Command, connect: Connect }[view];

  return (
    <div className={`app mode-${mode} view-${view}`}>
      <BrainStage />
      <header className="topbar">
        <div className="brand"><span className="b1">NEURAL</span><span className="b2">CORE</span><small>AI COMMAND CENTER</small></div>
        <div className="mode-switch" role="group" aria-label="Modo">
          <button className={mode === 'live' ? 'on' : ''} onClick={() => demoActive && demo.stop()}>REAL</button>
          <button className={mode === 'demo' ? 'on demo' : ''} onClick={() => !demoActive && demo.start()}>DEMO</button>
        </div>
        <div className="tb-right">
          {mode === 'live' && <span className={`conn c-${conn}`} title={conn}><i />{{ online: 'TEMPO REAL', connecting: 'CONECTANDO', offline: 'OFFLINE', unauthorized: 'SEM ACESSO', idle: '—' }[conn]}</span>}
          <Clock />
          <button className="btn icon" onClick={() => setSettingsOpen(!settingsOpen)} aria-label="Configurações" aria-expanded={settingsOpen}>⚙</button>
          <button className="btn icon" onClick={toggleFs} aria-label={fs ? 'Sair da tela cheia' : 'Tela cheia'}>{fs ? '⤡' : '⤢'}</button>
        </div>
        {settingsOpen && <Settings onClose={() => setSettingsOpen(false)} />}
      </header>
      <nav className="rail" aria-label="Ambientes">
        {NAV.map((n, i) => (
          <button key={n.id} className={view === n.id ? 'on' : ''} onClick={() => setState({ view: n.id })} title={`${n.label} (${i + 1})`} aria-current={view === n.id}>
            <span className="g">{n.glyph}</span><span className="l">{n.label}</span>
            {n.id === 'command' && pending > 0 && <em className="badge">{pending}</em>}
          </button>
        ))}
      </nav>
      <main className="main">
        {showAccess ? <Access /> : (
          <Suspense fallback={<div className="loading">carregando módulo…</div>}><Body /></Suspense>
        )}
      </main>
      {demoActive && <DemoOverlay />}
    </div>
  );
}
