import { useEffect, useRef, useState } from 'react';
import { AGENTS } from '../lib/agents';
import { api, refreshAll } from '../lib/api';
import { demo } from '../lib/demo';
import { setState, useSource, useStore } from '../lib/store';
import { Empty, fmtTime, Panel } from '../components/ui';

const VERBS: Record<string, string> = {
  pausar: 'pause', pause: 'pause', retomar: 'resume', resume: 'resume', reiniciar: 'restart', restart: 'restart', parar: 'stop', stop: 'stop',
  prioridade: 'set_priority', priority: 'set_priority', rodar: 'run_task', executar: 'run_task', run: 'run_task', diagnosticar: 'diagnose', diagnose: 'diagnose', ping: 'ping',
};
const HELP = [
  'pausar SALES · retomar SALES · reiniciar DEVELOPER · parar SCOUT',
  'prioridade DEVELOPER alta · rodar SCOUT "padarias em Sete Lagoas"',
  'diagnosticar ALL · ping CORE · abrir REVIEWER · demo · limpar',
];

interface Line { t: string; kind: 'in' | 'out' | 'err' | 'ok'; text: string }

export function Command() {
  const src = useSource();
  const mode = useStore((s) => s.mode);
  const [policy, setPolicy] = useState<{ requireApproval: string[]; autoApprove: string[] } | null>(null);
  useEffect(() => { if (mode === 'live') api('/api/session').then((r) => setPolicy(r.policy)).catch(() => {}); }, [mode]);
  const [lines, setLines] = useState<Line[]>([{ t: new Date().toISOString(), kind: 'out', text: 'COMMAND CENTER pronto. Digite "ajuda".' }]);
  const [cmd, setCmd] = useState('');
  const [hist, setHist] = useState<string[]>([]); const hi = useRef(-1);
  const pending = src.commands.filter((c) => c.status === 'pending_approval');
  const done = src.commands.filter((c) => c.status !== 'pending_approval').slice(0, 25);
  const say = (kind: Line['kind'], text: string) => setLines((l) => [...l.slice(-80), { t: new Date().toISOString(), kind, text }]);

  async function issue(target: string, action: string, params: Record<string, unknown> = {}) {
    if (mode === 'demo') { say('err', 'Modo demonstração: comandos não são enviados aos agentes.'); return; }
    try {
      const r = await api('/api/commands', { method: 'POST', body: { target, action, params, reason: 'COMMAND CENTER' } });
      say('ok', r.command.status === 'pending_approval' ? `${action} → ${target}: exige aprovação (veja ao lado).` : `${action} → ${target}: enfileirado.`);
      refreshAll();
    } catch (e: any) { say('err', e.message); }
  }

  async function run(raw: string) {
    const s = raw.trim(); if (!s) return;
    say('in', s); setHist((h) => [s, ...h].slice(0, 50)); hi.current = -1;
    const [verb, rawTarget, ...rest] = s.match(/"[^"]*"|\S+/g)!.map((x) => x.replace(/^"|"$/g, ''));
    const v = verb.toLowerCase();
    if (v === 'ajuda' || v === 'help') { HELP.forEach((h) => say('out', h)); return; }
    if (v === 'limpar' || v === 'clear') { setLines([]); return; }
    if (v === 'demo') { demo.start(); return; }
    const target = (rawTarget || '').toUpperCase();
    if (v === 'abrir' || v === 'open') { if (AGENTS.some((a) => a.id === target)) setState({ view: 'neural', selected: target }); else say('err', 'agente desconhecido'); return; }
    const action = VERBS[v];
    if (!action) { say('err', `Comando "${verb}" desconhecido. Digite "ajuda".`); return; }
    if (target !== 'ALL' && !AGENTS.some((a) => a.id === target)) { say('err', `Agente "${rawTarget ?? ''}" desconhecido. Use: ${AGENTS.map((a) => a.id).join(', ')}, ALL`); return; }
    const params = action === 'set_priority' ? { priority: rest[0] ?? 'normal' } : action === 'run_task' ? { task: rest.join(' ') } : {};
    await issue(target, action, params);
  }

  async function decide(id: string, ok: boolean) {
    if (mode === 'demo') { say('err', 'Modo demonstração: aprovações são apenas ilustrativas.'); return; }
    try { await api(`/api/commands/${id}/${ok ? 'approve' : 'reject'}`, { method: 'POST', body: {} }); say('ok', ok ? 'Aprovado.' : 'Rejeitado.'); refreshAll(); } catch (e: any) { say('err', e.message); }
  }

  return (
    <div className="view command">
      <div className="view-h"><h1>COMMAND CENTER</h1><p>Comandos, processos, prioridades e aprovações. Ações críticas (parar, reiniciar, gastar, publicar, mensagens externas) sempre passam por você.</p></div>
      <div className="cmd-grid">
        <Panel title="Console" code="NC-SHELL" className="console">
          <div className="term" role="log" aria-live="polite">
            {lines.map((l, i) => <div key={i} className={`tl-${l.kind}`}><time>{fmtTime(l.t)}</time>{l.kind === 'in' ? '› ' : ''}{l.text}</div>)}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); run(cmd); setCmd(''); }} className="term-in">
            <span>›</span>
            <input value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder='ex: pausar SALES' aria-label="Comando" autoComplete="off" spellCheck={false}
              onKeyDown={(e) => { if (e.key === 'ArrowUp') { hi.current = Math.min(hist.length - 1, hi.current + 1); setCmd(hist[hi.current] ?? ''); e.preventDefault(); } if (e.key === 'ArrowDown') { hi.current = Math.max(-1, hi.current - 1); setCmd(hist[hi.current] ?? ''); e.preventDefault(); } }} />
            <button className="btn sm primary">Executar</button>
          </form>
          <div className="quick">
            <button className="btn sm" onClick={() => run('diagnosticar ALL')}>Diagnosticar todos</button>
            <button className="btn sm" onClick={() => run('pausar ALL')}>Pausar todos</button>
            <button className="btn sm" onClick={() => run('retomar ALL')}>Retomar todos</button>
            <button className="btn sm" onClick={() => run('ping ALL')}>Ping</button>
          </div>
        </Panel>
        <div className="cmd-side">
          <Panel title="Aprovações pendentes" code={`${pending.length}`}>
            {pending.length ? <ul className="approvals">{pending.map((c) => (
              <li key={c.id}>
                <div><b>{c.action}</b> <span className="muted">· {c.origin === 'OPERATOR' ? 'você' : c.origin} → {c.target}</span></div>
                {c.reason && <p>{c.reason}</p>}
                {c.params && c.params !== '{}' && <code className="mono small">{c.params}</code>}
                <div className="row"><button className="btn sm primary" onClick={() => decide(c.id, true)}>Aprovar</button><button className="btn sm danger" onClick={() => decide(c.id, false)}>Rejeitar</button></div>
              </li>
            ))}</ul> : <Empty title="Nada aguardando você" />}
          </Panel>
          <Panel title="Decisões e comandos" code="AUDITORIA">
            {done.length ? <ul className="cmdlog">{done.map((c) => <li key={c.id} className={`cs-${c.status}`}><time>{fmtTime(c.ts)}</time><b>{c.action}</b><span>{c.target}</span><em>{c.status}</em></li>)}</ul> : <p className="muted">Sem histórico.</p>}
          </Panel>
          <Panel title="Política de autorização">
            {policy ? <>
              <p className="small">Sempre exigem aprovação: {policy.requireApproval.map((a) => <span key={a} className="tag">{a}</span>)}</p>
              <p className="small">Automáticas: {policy.autoApprove.map((a) => <span key={a} className="tag">{a}</span>)} · qualquer outra ação também exige aprovação.</p>
            </> : <p className="small muted">Conecte o servidor para ver a política ativa.</p>}
            <p className="small muted">Editável em <code>server/config/policy.json</code>. Agentes recebem comandos pelo heartbeat ou em <code>GET /api/agent/:id/commands</code>.</p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
