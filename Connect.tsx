import { useEffect, useMemo, useState } from 'react';
import { api, refreshAll } from '../lib/api';
import { getState, useSource, useStore } from '../lib/store';
import type { CatalogItem, Integration } from '../lib/types';
import { Empty, fmtAgo, Panel, StateDot, STATUS_LABEL } from '../components/ui';

function Copy({ text, label = 'Copiar' }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return <button className="btn xs" onClick={() => { navigator.clipboard?.writeText(text); setOk(true); setTimeout(() => setOk(false), 1200); }}>{ok ? 'Copiado ✓' : label}</button>;
}

function Editor({ item, existing, onClose }: { item: CatalogItem; existing?: Integration; onClose: () => void }) {
  const [name, setName] = useState(existing?.name ?? item.name);
  const [cfg, setCfg] = useState<Record<string, string>>(existing?.config ?? {});
  const [sec, setSec] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    setBusy(true); setErr(null);
    try {
      const body = { type: item.type, name, config: cfg, secrets: sec };
      if (existing) await api(`/api/connect/${existing.id}`, { method: 'PUT', body }); else await api('/api/connect', { method: 'POST', body });
      await refreshAll(); onClose();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Panel title={`${existing ? 'Editar' : 'Adicionar'} · ${item.name}`} code={item.cost} className="cn-editor" right={<button className="x" onClick={onClose} aria-label="Fechar">×</button>}>
      <p className="small">{item.description}</p>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label>Nome<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        {item.fields.map((f) => (
          <label key={f.key}>{f.label}{f.required && <em> *</em>}
            {f.secret ? (
              <input type="password" autoComplete="off" value={sec[f.key] ?? ''} placeholder={existing?.secrets[f.key] ? `salvo (${existing.secrets[f.key]}) — deixe vazio para manter` : f.placeholder} onChange={(e) => setSec({ ...sec, [f.key]: e.target.value })} />
            ) : (
              <input value={cfg[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => setCfg({ ...cfg, [f.key]: e.target.value })} />
            )}
          </label>
        ))}
        <div className="cn-perm"><b>Permissões</b><ul>{item.permissions.map((p) => <li key={p}>{p}</li>)}</ul></div>
        <div className="cn-steps"><b>Como configurar</b><ol>{item.instructions.map((p) => <li key={p}>{p}</li>)}</ol></div>
        <p className="small muted">Credenciais são cifradas (AES-256-GCM) no servidor e nunca voltam para o navegador.</p>
        {err && <p className="err-t">{err}</p>}
        <div className="row"><button className="btn primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar e testar'}</button><button type="button" className="btn" onClick={onClose}>Cancelar</button></div>
      </form>
    </Panel>
  );
}

function IntegrationRow({ i, item, onEdit }: { i: Integration; item?: CatalogItem; onEdit: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [res, setRes] = useState<{ ok: boolean; detail: string; services?: string[] } | null>(null);
  const [inbound, setInbound] = useState<{ path: string; hook_token?: string; webhook_secret?: string; verify_token?: string } | null>(null);
  const base = getState().apiBase || location.origin;
  async function act(a: 'test' | 'enable' | 'disable' | 'delete') {
    setBusy(a);
    try {
      if (a === 'delete') { if (!confirmDelete) { setConfirmDelete(true); setBusy(null); return; } await api(`/api/connect/${i.id}`, { method: 'DELETE' }); }
      else if (a === 'test') setRes(await api(`/api/connect/${i.id}/test`, { method: 'POST' }));
      else await api(`/api/connect/${i.id}/${a}`, { method: 'POST' });
      await refreshAll();
    } catch (e: any) { setRes({ ok: false, detail: e.message }); } finally { setBusy(null); }
  }
  const [confirmDelete, setConfirmDelete] = useState(false);
  const hookUrl = inbound ? `${base}${inbound.path}${i.type === 'webhook_in' ? `?token=${inbound.hook_token}` : ''}` : '';
  return (
    <li className={`cn-row is-${i.status}`}>
      <div className="cn-r1">
        <StateDot state={i.status} /><b>{i.name}</b><span className="tag">{item?.category ?? i.type}</span>
        <span className="cn-st">{STATUS_LABEL[i.status]}</span>
        {i.latency_ms != null && <span className="mono muted">{i.latency_ms} ms</span>}
        <span className="muted small">testada {fmtAgo(i.last_test)}</span>
      </div>
      {i.missing.length > 0 && <p className="small warn-t">Falta configurar: {i.missing.join(', ')}</p>}
      {i.last_error && i.status !== 'online' && <p className="small err-t">Diagnóstico: {i.last_error}{i.next_retry ? ` · nova tentativa automática ${fmtAgo(i.next_retry).replace('há', 'em')}` : ''}</p>}
      {res && <p className={`small ${res.ok ? 'ok-t' : 'err-t'}`}>{res.detail}{res.services?.length ? ` · ${res.services.slice(0, 8).join(' · ')}` : ''}</p>}
      {inbound && (
        <div className="cn-inbound">
          <div><span>URL de entrada</span><code>{hookUrl}</code><Copy text={hookUrl} /></div>
          {inbound.webhook_secret && i.type === 'github' && <div><span>Segredo do webhook</span><code>{inbound.webhook_secret}</code><Copy text={inbound.webhook_secret} /></div>}
          {inbound.verify_token && i.type === 'whatsapp_cloud' && <div><span>Verify token</span><code>{inbound.verify_token}</code><Copy text={inbound.verify_token} /></div>}
          {location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? <p className="small muted">Serviços na internet (GitHub, Meta) não alcançam localhost: exponha com um túnel gratuito (ex.: <code>cloudflared tunnel --url http://localhost:7777</code>).</p> : null}
        </div>
      )}
      <div className="row">
        <button className="btn xs" disabled={!!busy} onClick={() => act('test')}>{busy === 'test' ? 'Testando…' : 'Testar'}</button>
        <button className="btn xs" onClick={onEdit}>Configurar</button>
        <button className="btn xs" disabled={!!busy} onClick={() => act(i.enabled ? 'disable' : 'enable')}>{i.enabled ? 'Desativar' : 'Ativar'}</button>
        {i.inbound_path && <button className="btn xs" onClick={async () => setInbound(inbound ? null : await api(`/api/connect/${i.id}/inbound`))}>{inbound ? 'Ocultar URL' : 'URL de entrada'}</button>}
        <button className={`btn xs ${confirmDelete ? 'danger' : ''}`} disabled={!!busy} onClick={() => act('delete')} onBlur={() => setConfirmDelete(false)}>{confirmDelete ? `Remover "${i.name}"?` : 'Remover'}</button>
      </div>
    </li>
  );
}

function AgentGuide() {
  const [ingest, setIngest] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  useEffect(() => { api('/api/session').then((r) => setIngest(r.ingestToken)).catch(() => {}); }, []);
  const base = getState().apiBase || location.origin;
  const tok = show && ingest ? ingest : 'SEU_TOKEN_DE_INGESTAO';
  const curl = `curl -X POST ${base}/api/agent/SCOUT/heartbeat \\\n  -H "Authorization: Bearer ${tok}" -H "Content-Type: application/json" \\\n  -d '{"status":"busy","current_task":"Varrendo Google Maps","model":"claude-haiku-5-5","tools":["maps"]}'`;
  const ev = `curl -X POST ${base}/api/events \\\n  -H "Authorization: Bearer ${tok}" -H "Content-Type: application/json" \\\n  -d '{"source":"SCOUT","target":"OUTREACH","type":"lead.found","project_id":"lead-123","result":"Padaria sem site · score 92"}'`;
  return (
    <Panel title="Conectar um agente" code="nc.event/1" className="cn-guide">
      <p className="small">Qualquer agente (script Python/Node, workflow n8n, Claude Agent SDK) entra no cérebro com 2 chamadas HTTP. Também há um cliente pronto em <code>sdk/neural-core.js</code>.</p>
      <div className="cn-tok"><span>Token de ingestão</span><code>{ingest ? (show ? ingest : '••••••••••••••••') : '—'}</code>{ingest && <><button className="btn xs" onClick={() => setShow(!show)}>{show ? 'Ocultar' : 'Mostrar'}</button><Copy text={ingest} /></>}</div>
      <h4>1. Heartbeat (a cada 30s) — retorna comandos pendentes</h4>
      <pre className="code">{curl}</pre>
      <h4>2. Eventos</h4>
      <pre className="code">{ev}</pre>
      <p className="small muted">Campos: id, source, target, type, ts, status (ok|running|pending|retry|error), duration_ms, project_id, result, error, resources {'{tokens_in, tokens_out, cost_usd, cpu_ms, mem_mb, api_calls}'}, model, value (R$), data. Dados pessoais (e-mail, telefone, CPF) são mascarados automaticamente.</p>
    </Panel>
  );
}

export function Connect() {
  const mode = useStore((s) => s.mode);
  const conn = useStore((s) => s.conn);
  const catalog = useStore((s) => s.catalog);
  const { integrations } = useSource();
  const [edit, setEdit] = useState<{ item: CatalogItem; existing?: Integration } | null>(null);
  const cats = useMemo(() => [...new Set(catalog.map((c) => c.category))], [catalog]);

  if (mode === 'demo') return <div className="view connect"><div className="view-h"><h1>CONNECT</h1></div><Empty title="CONNECT só funciona no modo real">Saia da demonstração para configurar integrações de verdade.</Empty></div>;
  if (conn !== 'online') return <div className="view connect"><div className="view-h"><h1>CONNECT</h1></div><Empty title="Servidor não conectado">Inicie o servidor NEURAL CORE e entre com o token do operador para gerenciar integrações.</Empty></div>;

  return (
    <div className="view connect">
      <div className="view-h"><h1>CONNECT</h1><p>Adicione ferramentas sem editar código. Gratuitas e de baixo custo primeiro.</p></div>
      <div className="cn-grid">
        <div className="cn-left">
          <Panel title="Integrações ativas" code={`${integrations.length}`}>
            {integrations.length ? <ul className="cn-list">{integrations.map((i) => <IntegrationRow key={i.id} i={i} item={catalog.find((c) => c.type === i.type)} onEdit={() => setEdit({ item: catalog.find((c) => c.type === i.type)!, existing: i })} />)}</ul>
              : <Empty title="Nenhuma integração ainda">Comece pelo Webhook universal: é grátis e conecta qualquer agente ou workflow do n8n.</Empty>}
          </Panel>
          <AgentGuide />
        </div>
        <div className="cn-right">
          {edit ? <Editor key={edit.item.type + (edit.existing?.id ?? '')} item={edit.item} existing={edit.existing} onClose={() => setEdit(null)} /> : cats.map((cat) => (
            <div key={cat} className="cn-cat">
              <h4>{cat}</h4>
              <div className="cn-cards">{catalog.filter((c) => c.category === cat).map((c) => (
                <button key={c.type} className="cn-card" onClick={() => setEdit({ item: c })}>
                  <b>{c.name}</b><span className="tag">{c.cost}</span><small>{c.description}</small>
                </button>
              ))}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
