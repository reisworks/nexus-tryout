import { useEffect, useMemo, useRef } from 'react';
import { AGENTS, agentMeta } from '../lib/agents';
import { onEvent, useSource, useStore } from '../lib/store';
import { Empty, fmtTime, StateDot } from '../components/ui';

const LANES = AGENTS.filter((a) => a.stage >= 0).sort((a, b) => a.stage - b.stage);

export function LiveFlow() {
  const src = useSource();
  const mode = useStore((s) => s.mode);
  const fx = useRef<HTMLDivElement>(null);

  // cada projeto fica na raia do último agente que trabalhou nele
  const projects = useMemo(() => {
    const m = new Map<string, { id: string; agent: string; last: string; status: string; label: string; n: number }>();
    for (const e of src.events) {
      if (!e.project_id) continue;
      const agent = agentMeta(e.source)?.stage! >= 0 ? e.source : agentMeta(e.target)?.stage! >= 0 ? e.target! : null;
      const p = m.get(e.project_id) || { id: e.project_id, agent: agent ?? 'SCOUT', last: e.ts, status: e.status, label: e.project_id, n: 0 };
      if (agent) p.agent = agent;
      p.last = e.ts; p.status = e.status; p.n++;
      if (e.type === 'lead.found' && e.result) p.label = e.result.split('·')[0].trim();
      if (e.type === 'site.delivered') p.agent = 'DELIVERY';
      m.set(e.project_id, p);
    }
    return [...m.values()];
  }, [src.events]);

  const laneStats = useMemo(() => {
    const m = new Map<string, { n: number; err: number; last?: string }>();
    for (const e of src.events) { if (e.type === 'heartbeat') continue; const s = m.get(e.source) || { n: 0, err: 0 }; s.n++; if (e.status === 'error') s.err++; s.last = e.result ?? e.type; m.set(e.source, s); }
    return m;
  }, [src.events]);

  // arcos animados entre raias para cada transferência real de informação
  useEffect(() => onEvent((ev) => {
    if (!ev.target || ev.type === 'heartbeat' || !fx.current) return;
    const a = agentMeta(ev.source)?.stage ?? -1, b = agentMeta(ev.target)?.stage ?? -1;
    const host = fx.current; const w = host.clientWidth / LANES.length;
    const x1 = a >= 0 ? (a + 0.5) * w : b >= 0 ? (b + 0.5) * w : -1;
    const x2 = b >= 0 ? (b + 0.5) * w : x1;
    if (x1 < 0) return;
    const el = document.createElement('div');
    el.className = `flow-spark ${ev.status === 'error' ? 'err' : ''}`;
    el.textContent = ev.type;
    el.style.left = `${x1}px`;
    host.appendChild(el);
    el.animate([{ transform: 'translate(-50%, 0) scale(.6)', opacity: 0 }, { transform: `translate(calc(-50% + ${(x2 - x1) / 2}px), -46px) scale(1)`, opacity: 1, offset: 0.5 }, { transform: `translate(calc(-50% + ${x2 - x1}px), 0) scale(.6)`, opacity: 0 }], { duration: 1500, easing: 'cubic-bezier(.4,0,.2,1)' }).onfinish = () => el.remove();
  }), []);

  const handoffs = src.events.filter((e) => e.target && e.type !== 'heartbeat').slice(-8).reverse();

  return (
    <div className="view flow">
      <div className="view-h"><h1>LIVE FLOW</h1><p>Cada projeto anda pela raia do agente que está trabalhando nele agora. Cada transferência real entre agentes vira um arco.</p></div>
      <div className="flow-board" style={{ gridTemplateColumns: `repeat(${LANES.length}, 1fr)` }}>
        {LANES.map((l) => {
          const a = src.agents.find((x) => x.id === l.id); const st = laneStats.get(l.id);
          return (
            <div key={l.id} className="lane" style={{ ['--c' as any]: l.color }}>
              <div className="lane-h"><StateDot state={a?.state ?? 'not_connected'} /><b>{l.id}</b><small>{l.label}</small></div>
              <div className="lane-body">
                {projects.filter((p) => p.agent === l.id).map((p) => (
                  <div key={p.id} className={`token st-${p.status}`} title={p.id}>
                    <b>{p.label}</b><small>{p.n} eventos · {fmtTime(p.last)}</small>
                  </div>
                ))}
              </div>
              <div className="lane-f"><span className="num">{st?.n ?? 0}</span> ev{st?.err ? <em> · {st.err} erro</em> : null}</div>
            </div>
          );
        })}
        <div className="flow-fx" ref={fx} />
      </div>
      <div className="flow-log">
        <h4>Transferências recentes</h4>
        {handoffs.length ? (
          <ol>{handoffs.map((e) => <li key={e.id} className={`st-${e.status}`}><time>{fmtTime(e.ts)}</time><b>{e.source}</b><span className="arrow">━━▶</span><b>{e.target}</b><span>{e.result ?? e.type}</span></li>)}</ol>
        ) : <Empty title={mode === 'live' ? 'Nenhum fluxo real em andamento' : 'Aguardando a demonstração'}>Projetos aparecem quando eventos trazem <code>project_id</code>.</Empty>}
      </div>
    </div>
  );
}
