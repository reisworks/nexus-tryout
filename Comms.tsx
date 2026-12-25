import { useMemo, useState } from 'react';
import { AGENTS } from '../lib/agents';
import { useSource } from '../lib/store';
import type { NCEvent } from '../lib/types';
import { Empty, fmtDur, fmtTime, Panel } from '../components/ui';

export function Comms() {
  const src = useSource();
  const [agent, setAgent] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [hideHb, setHideHb] = useState(true);
  const [sel, setSel] = useState<NCEvent | null>(null);

  const list = useMemo(() => src.events.filter((e) =>
    (!hideHb || e.type !== 'heartbeat') && (!agent || e.source === agent || e.target === agent) && (!status || e.status === status) &&
    (!q || `${e.type} ${e.result ?? ''} ${e.project_id ?? ''} ${e.source} ${e.target ?? ''}`.toLowerCase().includes(q.toLowerCase())),
  ).slice(-300).reverse(), [src.events, agent, q, status, hideHb]);

  const pairs = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of src.events) if (e.target && e.type !== 'heartbeat') m.set(`${e.source} → ${e.target}`, (m.get(`${e.source} → ${e.target}`) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [src.events]);

  const types = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of src.events) m.set(e.type, (m.get(e.type) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  }, [src.events]);

  return (
    <div className="view comms">
      <div className="view-h"><h1>COMMUNICATION CENTER</h1><p>Mensagens, eventos e transferências entre agentes no padrão nc.event/1.</p></div>
      <div className="comms-grid">
        <Panel title="Fluxo de eventos" code={`${list.length} visíveis`} className="comms-list" right={
          <div className="filters">
            <select value={agent} onChange={(e) => setAgent(e.target.value)} aria-label="Filtrar por agente"><option value="">todos os agentes</option>{AGENTS.map((a) => <option key={a.id}>{a.id}</option>)}</select>
            <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filtrar por estado"><option value="">todo estado</option>{['ok', 'running', 'pending', 'retry', 'error'].map((s) => <option key={s}>{s}</option>)}</select>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="buscar…" aria-label="Buscar eventos" />
            <label className="chk"><input type="checkbox" checked={hideHb} onChange={(e) => setHideHb(e.target.checked)} /> ocultar heartbeats</label>
          </div>
        }>
          {list.length ? (
            <table className="evtable">
              <thead><tr><th>hora</th><th>origem</th><th>destino</th><th>tipo</th><th>resultado</th><th>dur.</th></tr></thead>
              <tbody>{list.map((e) => (
                <tr key={e.id} className={`st-${e.status} ${sel?.id === e.id ? 'sel' : ''}`} onClick={() => setSel(e)} tabIndex={0} onKeyDown={(k) => k.key === 'Enter' && setSel(e)}>
                  <td className="mono">{fmtTime(e.ts)}</td><td><b>{e.source}</b></td><td>{e.target ?? '—'}</td><td className="mono">{e.type}</td><td className="res">{e.error?.message ?? e.result ?? ''}</td><td className="mono">{fmtDur(e.duration_ms)}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : <Empty title="Nenhum evento">Sem eventos com esses filtros.</Empty>}
        </Panel>
        <div className="comms-side">
          <Panel title="Evento selecionado" code="nc.event/1">
            {sel ? <pre className="json">{JSON.stringify(sel, null, 2)}</pre> : <p className="muted">Clique num evento para ver o registro completo.</p>}
          </Panel>
          <Panel title="Canais mais ativos">
            {pairs.length ? <ul className="bars">{pairs.map(([k, n]) => <li key={k}><span>{k}</span><i style={{ width: `${(n / pairs[0][1]) * 100}%` }} /><b>{n}</b></li>)}</ul> : <p className="muted">—</p>}
          </Panel>
          <Panel title="Tipos de evento">
            {types.length ? <ul className="bars">{types.map(([k, n]) => <li key={k}><span className="mono">{k}</span><i style={{ width: `${(n / types[0][1]) * 100}%` }} /><b>{n}</b></li>)}</ul> : <p className="muted">—</p>}
          </Panel>
        </div>
      </div>
    </div>
  );
}
