import { useEffect, useMemo, useRef, useState } from 'react';
import { AGENTS, EXTERNAL_NODES, agentMeta } from '../lib/agents';
import { onEvent, setState, useSource, useStore } from '../lib/store';
import { Empty, Panel, StateDot, STATUS_LABEL } from '../components/ui';

const W = 1000, H = 680, CX = 500, CY = 340;
const TYPE_TO_EXT: Record<string, string> = { github: 'GITHUB', n8n: 'N8N', whatsapp_cloud: 'WHATSAPP', webhook_in: 'WEBHOOK', anthropic: 'ANTHROPIC', openai: 'OPENAI', telegram: 'TELEGRAM', supabase: 'SUPABASE', http_health: 'MONITOR' };

export function NetworkView() {
  const src = useSource();
  const mode = useStore((s) => s.mode);
  const conn = useStore((s) => s.conn);
  const [focus, setFocus] = useState<string | null>(null);
  const pulseLayer = useRef<SVGGElement>(null);

  // nós externos: integrações configuradas + fontes externas vistas nos eventos
  const externals = useMemo(() => {
    const set = new Map<string, { id: string; label: string; kind: string; status?: string }>();
    if (mode === 'live' && conn === 'online') set.set('SQLITE', { id: 'SQLITE', ...EXTERNAL_NODES.SQLITE, status: 'online' });
    for (const i of src.integrations) { const id = TYPE_TO_EXT[i.type]; if (id) set.set(id, { id, label: i.name, kind: EXTERNAL_NODES[id]?.kind ?? 'api', status: i.status }); }
    for (const h of src.health?.integrations ?? []) { const id = TYPE_TO_EXT[h.type]; if (id && !set.has(id)) set.set(id, { id, label: h.name, kind: EXTERNAL_NODES[id]?.kind ?? 'api', status: h.status }); }
    for (const e of src.events) for (const n of [e.source, e.target]) if (n && !agentMeta(n) && !set.has(n)) set.set(n, { id: n, label: EXTERNAL_NODES[n]?.label ?? n, kind: EXTERNAL_NODES[n]?.kind ?? 'api' });
    return [...set.values()];
  }, [src.integrations, src.health, src.events, mode, conn]);

  const pos = useMemo(() => {
    const p = new Map<string, { x: number; y: number }>();
    p.set('CORE', { x: CX, y: CY });
    const ring = AGENTS.filter((a) => a.id !== 'CORE');
    ring.forEach((a, i) => { const t = (i / ring.length) * Math.PI * 2 - Math.PI / 2; p.set(a.id, { x: CX + Math.cos(t) * 215, y: CY + Math.sin(t) * 195 }); });
    externals.forEach((n, i) => { const t = (i / Math.max(1, externals.length)) * Math.PI * 2 - Math.PI / 2 + 0.26; p.set(n.id, { x: CX + Math.cos(t) * 430, y: CY + Math.sin(t) * 300 }); });
    return p;
  }, [externals]);

  const observed = useMemo(() => {
    const m = new Map<string, { a: string; b: string; n: number; err: number }>();
    for (const e of src.events) {
      if (!e.target || e.type === 'heartbeat') continue;
      const k = `${e.source}>${e.target}`;
      const v = m.get(k) || { a: e.source, b: e.target, n: 0, err: 0 };
      v.n++; if (e.status === 'error') v.err++; m.set(k, v);
    }
    return [...m.values()];
  }, [src.events]);

  // impulsos animados nas arestas, guiados pelos eventos reais
  useEffect(() => {
    const live: { el: SVGCircleElement; a: { x: number; y: number }; b: { x: number; y: number }; t0: number }[] = [];
    let raf = 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      for (let i = live.length - 1; i >= 0; i--) {
        const p = live[i]; const k = (t - p.t0) / 1100;
        if (k >= 1) { p.el.remove(); live.splice(i, 1); continue; }
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        p.el.setAttribute('cx', String(p.a.x + (p.b.x - p.a.x) * e)); p.el.setAttribute('cy', String(p.a.y + (p.b.y - p.a.y) * e));
        p.el.setAttribute('opacity', String(Math.sin(k * Math.PI)));
      }
    };
    raf = requestAnimationFrame(loop);
    const off = onEvent((ev) => {
      if (!ev.target || !pulseLayer.current) return;
      const a = pos.get(ev.source), b = pos.get(ev.target); if (!a || !b) return;
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      el.setAttribute('r', ev.type === 'heartbeat' ? '2.5' : '5'); el.setAttribute('class', `pulse ${ev.status === 'error' ? 'err' : ''}`);
      pulseLayer.current.appendChild(el); live.push({ el, a, b, t0: performance.now() });
    });
    return () => { cancelAnimationFrame(raf); off(); live.forEach((p) => p.el.remove()); };
  }, [pos]);

  const structural = [
    ...AGENTS.flatMap((a) => a.links.map((b) => [a.id, b] as const)).filter(([a, b]) => a < b || !agentMeta(b)?.links.includes(a)),
    ...externals.filter((x) => x.id === 'SQLITE').map(() => ['GUARDIAN', 'SQLITE'] as const),
  ];
  const focusSet = focus ? new Set([focus, ...observed.filter((o) => o.a === focus || o.b === focus).flatMap((o) => [o.a, o.b]), ...(agentMeta(focus)?.links ?? [])]) : null;
  const ag = (id: string) => src.agents.find((a) => a.id === id);
  const focused = focus ? (agentMeta(focus) ? ag(focus) : externals.find((x) => x.id === focus)) : null;

  return (
    <div className="view network">
      <div className="view-h"><h1>NETWORK VIEW</h1><p>Agentes, APIs, ferramentas, bancos e serviços. Linhas finas = arquitetura prevista · linhas fortes = tráfego real observado.</p></div>
      <div className="net-wrap">
        <svg viewBox={`0 0 ${W} ${H}`} className="net-svg" role="img" aria-label="Mapa da rede de agentes">
          <defs>
            <radialGradient id="ng"><stop offset="0" stopColor="#7fefff" stopOpacity=".9" /><stop offset="1" stopColor="#00b7ff" stopOpacity="0" /></radialGradient>
          </defs>
          {[150, 260, 360].map((r) => <ellipse key={r} cx={CX} cy={CY} rx={r * 1.15} ry={r} className="net-orbit" />)}
          {structural.map(([a, b]) => { const p = pos.get(a), q = pos.get(b); if (!p || !q) return null; return <line key={a + b} x1={p.x} y1={p.y} x2={q.x} y2={q.y} className={`net-edge s ${focusSet && !(focusSet.has(a) && focusSet.has(b)) ? 'dim' : ''}`} />; })}
          {observed.map((o) => { const p = pos.get(o.a), q = pos.get(o.b); if (!p || !q) return null; return (
            <g key={o.a + o.b} className={focusSet && !(focusSet.has(o.a) && focusSet.has(o.b)) ? 'dim' : ''}>
              <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} className={`net-edge o ${o.err ? 'err' : ''}`} strokeWidth={Math.min(4, 0.8 + Math.log2(1 + o.n))} />
              <text x={(p.x + q.x) / 2} y={(p.y + q.y) / 2 - 4} className="net-n">{o.n}</text>
            </g>
          ); })}
          <g ref={pulseLayer} />
          {[...pos.entries()].map(([id, p]) => {
            const m = agentMeta(id); const a = ag(id); const ext = externals.find((x) => x.id === id);
            const state = m ? a?.state ?? 'not_connected' : ext?.status ?? 'seen';
            return (
              <g key={id} transform={`translate(${p.x},${p.y})`} className={`net-node ${m ? 'agent' : 'ext ' + (ext?.kind ?? '')} st-${state} ${focus === id ? 'focus' : ''} ${focusSet && !focusSet.has(id) ? 'dim' : ''}`} onClick={() => setFocus(focus === id ? null : id)} tabIndex={0} role="button" aria-label={id} onKeyDown={(e) => e.key === 'Enter' && setFocus(id)}>
                {id === 'CORE' && <circle r="46" fill="url(#ng)" opacity=".25" />}
                {m ? <circle r={id === 'CORE' ? 26 : 17} className="nn-c" /> : <rect x="-15" y="-15" width="30" height="30" transform="rotate(45)" className="nn-c" />}
                <circle r={id === 'CORE' ? 32 : 22} className="nn-ring" />
                <text y={id === 'CORE' ? 48 : m ? 38 : 34} className="nn-t">{m ? id : ext?.label ?? id}</text>
              </g>
            );
          })}
        </svg>
        {focused && (
          <Panel className="net-side" title={focus!} code={agentMeta(focus!) ? 'AGENTE' : 'EXTERNO'} right={<button className="x" onClick={() => setFocus(null)} aria-label="Fechar">×</button>}>
            {agentMeta(focus!) ? (
              <>
                <p><StateDot state={(focused as any).state} /> {(focused as any).role}</p>
                <button className="btn sm" onClick={() => setState({ view: 'neural', selected: focus })}>Abrir no NEURAL VIEW</button>
              </>
            ) : (
              <p>{(focused as any).label} · {STATUS_LABEL[(focused as any).status] ?? 'visto nos eventos'}</p>
            )}
            <h4>Tráfego observado</h4>
            <ul className="plain">{observed.filter((o) => o.a === focus || o.b === focus).map((o) => <li key={o.a + o.b} className="mono">{o.a} → {o.b} · {o.n}{o.err ? ` · ${o.err} erro(s)` : ''}</li>)}</ul>
          </Panel>
        )}
        {mode === 'live' && observed.length === 0 && <div className="net-empty"><Empty title="Nenhum tráfego real ainda">Quando agentes trocarem eventos com <code>target</code>, as conexões acendem aqui.</Empty></div>}
      </div>
    </div>
  );
}
