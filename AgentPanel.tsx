import { useEffect, useMemo, useState } from 'react';
import { agentMeta, STATE_LABEL } from '../lib/agents';
import { api } from '../lib/api';
import { setState, useSource, useStore } from '../lib/store';
import type { AgentDetail, NCEvent } from '../lib/types';
import { fmtAgo, fmtDur, fmtNum, fmtPct, fmtTime, Panel, StateDot } from './ui';

export function EventLine({ e, compact }: { e: NCEvent; compact?: boolean }) {
  return (
    <li className={`evl st-${e.status}`}>
      <time>{fmtTime(e.ts)}</time>
      <span className="evl-route">{e.source}{e.target ? <><em>→</em>{e.target}</> : null}</span>
      <span className="evl-type">{e.type}</span>
      {!compact && <span className="evl-res">{e.error?.message ? `${e.result ?? ''} · ${e.error.message}` : e.result}</span>}
    </li>
  );
}

export function AgentPanel({ id }: { id: string }) {
  const meta = agentMeta(id)!;
  const mode = useStore((s) => s.mode);
  const src = useSource();
  const a = src.agents.find((x) => x.id === id);
  const [detail, setDetail] = useState<AgentDetail | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const lastEv = src.events.filter((e) => e.source === id || e.target === id).at(-1)?.id;

  useEffect(() => {
    if (mode !== 'live') { setDetail(null); return; }
    let alive = true;
    const t = setTimeout(() => api<AgentDetail>(`/api/agents/${id}`).then((d) => alive && setDetail(d)).catch(() => {}), 150);
    return () => { alive = false; clearTimeout(t); };
  }, [id, mode, lastEv]);

  const history = useMemo(() => (detail?.history ?? src.events.filter((e) => e.source === id || e.target === id)).filter((e) => e.type !== 'heartbeat').slice(-14).reverse(), [detail, src.events, id]);
  const errors = useMemo(() => (detail?.errors ?? src.events.filter((e) => e.source === id && e.status === 'error')).slice(-4).reverse(), [detail, src.events, id]);
  const received = src.events.filter((e) => e.target === id && e.type !== 'heartbeat').length;
  const sent = src.events.filter((e) => e.source === id && e.target && e.type !== 'heartbeat').length;

  async function command(action: string) {
    if (mode === 'demo') { setMsg('Demonstração: comandos não são enviados.'); return; }
    setBusy(action); setMsg(null);
    try {
      const r = await api('/api/commands', { method: 'POST', body: { target: id, action, reason: 'Painel do agente' } });
      setMsg(r.command.status === 'pending_approval' ? `"${action}" aguardando sua aprovação no COMMAND CENTER.` : `"${action}" enfileirado. O agente recebe no próximo heartbeat.`);
    } catch (e: any) { setMsg(e.message); } finally { setBusy(null); }
  }

  if (!a) return null;
  const notConnected = a.state === 'not_connected';
  return (
    <Panel className="agent-panel" title={<><StateDot state={a.state} /> {a.id}</>} code={meta.region.toUpperCase()} right={<button className="x" onClick={() => setState({ selected: null })} aria-label="Fechar painel">×</button>}>
      <div className="ap-state" data-state={a.state}>
        <span>{STATE_LABEL[a.state]}</span>
        <span className="muted">{a.id === 'GUARDIAN' && mode === 'live' ? 'watchdog do servidor' : `último sinal ${fmtAgo(a.last_seen)}`}</span>
      </div>
      <p className="ap-role">{a.role}</p>

      {notConnected ? (
        <div className="ap-nc">
          <b>Este agente ainda não enviou nenhum sinal real.</b>
          <p>Para ele aparecer vivo, o processo do agente deve enviar heartbeats para <code>POST /api/agent/{a.id}/heartbeat</code> (guia completo em CONNECT).</p>
        </div>
      ) : (
        <>
          <dl className="ap-grid">
            <div><dt>Tarefa atual</dt><dd>{a.current_task ?? <span className="muted">nenhuma</span>}</dd></div>
            <div><dt>Modelo de IA</dt><dd className="mono">{a.model ?? '—'}</dd></div>
            <div><dt>Ferramentas</dt><dd>{a.tools.length ? a.tools.map((t) => <span key={t} className="tag">{t}</span>) : '—'}</dd></div>
            <div><dt>Comunicando com</dt><dd>{a.peers.length ? a.peers.map((p) => <button key={p.id + p.dir} className="tag link" onClick={() => setState({ selected: p.id })}>{p.dir === 'out' ? '→' : '←'} {p.id} <small>{p.n}</small></button>) : <span className="muted">ninguém na última hora</span>}</dd></div>
            <div><dt>Dados recebidos / enviados</dt><dd className="mono">{fmtNum(received)} ↓ · {fmtNum(sent)} ↑</dd></div>
            <div><dt>Próximas ações</dt><dd>{a.next_actions.length ? <ul className="plain">{a.next_actions.map((n) => <li key={n}>{n}</li>)}</ul> : '—'}</dd></div>
          </dl>
          <div className="ap-kpis">
            <div><b className="num">{fmtNum(a.kpi.events24h)}</b><span>eventos 24h</span></div>
            <div><b className="num">{fmtPct(a.kpi.errorRate)}</b><span>taxa de erro</span></div>
            <div><b className="num">{fmtDur(a.kpi.avgDurationMs)}</b><span>tempo médio</span></div>
            <div><b className="num">{a.cpu != null ? `${a.cpu}%` : '—'}</b><span>CPU</span></div>
            <div><b className="num">{a.mem_mb != null ? `${a.mem_mb} MB` : '—'}</b><span>memória</span></div>
            <div><b className="num">{a.kpi.tokens ? `${(a.kpi.tokens / 1000).toFixed(1)}k` : '0'}</b><span>tokens</span></div>
            <div><b className="num">US$ {a.kpi.cost_usd.toFixed(2)}</b><span>custo IA</span></div>
            <div><b className="num">{fmtNum(a.kpi.api_calls)}</b><span>chamadas API</span></div>
          </div>
        </>
      )}

      {errors.length > 0 && (
        <div className="ap-sec"><h4>Erros identificados</h4><ul className="evlist">{errors.map((e) => <EventLine key={e.id} e={e} />)}</ul></div>
      )}
      <div className="ap-sec">
        <h4>Histórico de atividades</h4>
        {history.length ? <ul className="evlist">{history.map((e) => <EventLine key={e.id} e={e} />)}</ul> : <p className="muted">Sem atividade registrada.</p>}
      </div>
      {id !== 'GUARDIAN' && (
        <div className="ap-actions">
          {['pause', 'resume', 'restart', 'diagnose'].map((c) => (
            <button key={c} className="btn sm" disabled={!!busy || notConnected} onClick={() => command(c)} title={notConnected ? 'Agente não conectado' : undefined}>
              {{ pause: 'Pausar', resume: 'Retomar', restart: 'Reiniciar', diagnose: 'Diagnosticar' }[c]}
            </button>
          ))}
        </div>
      )}
      {msg && <p className="ap-msg" role="status">{msg}</p>}
    </Panel>
  );
}
