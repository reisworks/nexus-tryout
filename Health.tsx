import { AGENTS, STATE_LABEL } from '../lib/agents';
import { setState, useSource, useStore } from '../lib/store';
import { EventLine } from '../components/AgentPanel';
import { Empty, fmtAgo, fmtPct, Panel, Ring, StateDot, STATUS_LABEL } from '../components/ui';

const up = (s: number) => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return `${d ? d + 'd ' : ''}${h}h ${m}m`; };

export function Health() {
  const src = useSource();
  const mode = useStore((s) => s.mode);
  const conn = useStore((s) => s.conn);
  const h = src.health;
  if (!h) return <div className="view health"><div className="view-h"><h1>SYSTEM HEALTH</h1></div><Empty title="Servidor desconectado">{conn === 'offline' ? 'O GUARDIAN do servidor não responde. Verifique se o NEURAL CORE está rodando (npm start).' : 'Faça login no modo real ou rode a DEMO.'}</Empty></div>;
  const avail = h.agents.total ? (h.agents.online) / h.agents.total : 0;
  const slots = Array.from({ length: 60 }, (_, i) => { const m = new Date(Date.now() - (59 - i) * 60e3).toISOString().slice(0, 16); return h.perMinute.find((p) => p.m === m) ?? { m, n: 0, e: 0 }; });
  const maxMin = Math.max(1, ...slots.map((p) => p.n));

  return (
    <div className="view health">
      <div className="view-h"><h1>SYSTEM HEALTH</h1><p>Falhas, disponibilidade, latência, consumo e recuperação automática.</p></div>
      <div className="hl-top">
        <div className="hl-ring"><Ring value={avail} size={86} label="disponibilidade" /><div><b className="num">{fmtPct(avail)}</b><span>agentes respondendo ({h.agents.online}/{h.agents.total})</span></div></div>
        <div><b className="num">{fmtPct(h.errorRate1h)}</b><span>erro na última hora ({h.errors1h}/{h.events1h})</span></div>
        <div><b className="num">{h.recoveries24h}</b><span>tentativas de recuperação 24h</span></div>
        <div><b className="num">{up(h.server.uptimeSec)}</b><span>servidor no ar · {h.server.rssMb} MB</span></div>
        <div><b className="num">{h.server.ingested}</b><span>eventos aceitos · {h.server.rejected} rejeitados</span></div>
        <div><b className="num">{fmtAgo(h.server.lastWatch)}</b><span>última varredura do GUARDIAN</span></div>
      </div>
      <div className="hl-grid">
        <Panel title="Heartbeats dos agentes" code="LIVENESS">
          <ul className="hb-grid">
            {AGENTS.map((m) => { const a = src.agents.find((x) => x.id === m.id)!; return (
              <li key={m.id} className={`st-${a.state}`} onClick={() => setState({ view: 'neural', selected: m.id })}>
                <StateDot state={a.state} /><b>{m.id}</b><span>{STATE_LABEL[a.state]}</span><small>{fmtAgo(a.last_seen)}</small>
              </li>
            ); })}
          </ul>
        </Panel>
        <Panel title="Integrações e APIs" code="CONNECT">
          {h.integrations.length ? (
            <table className="itable"><tbody>{h.integrations.map((i) => (
              <tr key={i.id} className={`is-${i.status}`}>
                <td><StateDot state={i.status} /> {i.name}</td><td>{STATUS_LABEL[i.status]}</td><td className="mono">{i.latency_ms != null ? `${i.latency_ms} ms` : '—'}</td>
                <td className="muted">{i.status === 'failed' ? (i.next_retry ? `nova tentativa ${fmtAgo(i.next_retry).replace('há', 'em')}` : 'sem novas tentativas') : `testada ${fmtAgo(i.last_test)}`}</td>
              </tr>
            ))}</tbody></table>
          ) : <Empty title="Nenhuma integração">Adicione em CONNECT.</Empty>}
        </Panel>
        <Panel title="Atividade por minuto (1h)" code="THROUGHPUT">
          {h.perMinute.length ? (
            <div className="minbars">{slots.map((p) => <i key={p.m} title={`${p.m.slice(11)} · ${p.n} eventos · ${p.e} erros`} style={{ height: `${(p.n / maxMin) * 100}%` }}>{p.e > 0 && <b style={{ height: `${(p.e / p.n) * 100}%` }} />}</i>)}</div>
          ) : <p className="muted">{mode === 'demo' ? 'Indisponível na demonstração.' : 'Sem eventos na última hora.'}</p>}
        </Panel>
        <Panel title="Diagnóstico automático" code="GUARDIAN">
          {src.diagnostics.length === 0 && <p className="muted">Nenhum problema detectado na última varredura.</p>}
          <ul className="diag">{src.diagnostics.map((d, i) => <li key={i} className={`dg-${d.level}`}><b>{d.title}</b><span>{d.detail}</span></li>)}</ul>
        </Panel>
        <Panel title="Incidentes e recuperações" code="LOG" className="span2">
          {h.incidents.length ? <ul className="evlist">{[...h.incidents].reverse().map((e) => <EventLine key={e.id} e={e} />)}</ul> : <p className="muted">Nenhum incidente registrado.</p>}
        </Panel>
      </div>
    </div>
  );
}
