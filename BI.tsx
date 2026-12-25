import { useSource, useStore } from '../lib/store';
import { Counter, Empty, fmtBRL, fmtDur, fmtPct, Panel, Spark } from '../components/ui';

export function BI() {
  const m = useSource().metrics;
  const mode = useStore((s) => s.mode);
  if (!m) return <div className="view bi"><div className="view-h"><h1>BUSINESS INTELLIGENCE</h1></div><Empty title="Sem conexão com o servidor">Conecte o servidor NEURAL CORE (ou rode a DEMO) para ver os resultados.</Empty></div>;

  const funnel = [
    ['Clientes encontrados', m.leadsFound], ['Clientes contatados', m.leadsContacted], ['Respostas recebidas', m.replies],
    ['Negociações em andamento', m.negotiating], ['Vendas fechadas', m.dealsWon], ['Sites entregues', m.sitesDelivered],
  ] as const;
  const top = Math.max(1, ...funnel.map((f) => f[1]));
  const series = (t: string, val = false) => {
    const days = Array.from({ length: 14 }, (_, i) => new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(0, 10));
    return days.map((d) => { const r = m.series.find((s) => s.d === d && s.type === t); return r ? (val ? r.v : r.n) : 0; });
  };
  const margin = m.revenue ? m.profit / m.revenue : null;

  return (
    <div className="view bi">
      <div className="view-h"><h1>BUSINESS INTELLIGENCE</h1><p>{mode === 'live' ? `Últimos ${m.days} dias · calculado só a partir de eventos reais (${m.totalEvents} registrados).` : 'Resultados da jornada simulada.'}</p></div>
      {mode === 'live' && !m.hasData && (
        <div className="bi-note">Nenhum evento de negócio real ainda. Os números abaixo são zero de verdade, não placeholders. Envie eventos <code>lead.found</code>, <code>lead.contacted</code>, <code>deal.won</code>, <code>payment.received</code> (com <code>value</code> em R$) e <code>cost.incurred</code> para preencher.</div>
      )}
      <div className="bi-hero">
        <div className="bh-main">
          <span>Faturamento</span><b><Counter value={m.revenue} format={fmtBRL} /></b>
          <Spark data={series('payment.received', true)} w={220} h={36} />
        </div>
        <div><span>Custos operacionais</span><b><Counter value={m.costs} format={fmtBRL} /></b><small>+ IA: US$ {m.aiCostUsd.toFixed(2)}</small></div>
        <div className={m.profit < 0 ? 'neg' : ''}><span>Lucro</span><b><Counter value={m.profit} format={fmtBRL} /></b><small>margem {fmtPct(margin)}</small></div>
        <div><span>Taxa de conversão</span><b>{fmtPct(m.conversionRate)}</b><small>vendas ÷ contatados</small></div>
        <div><span>Tempo médio de execução</span><b>{fmtDur(m.avgProjectMs)}</b><small>início → entrega</small></div>
        <div><span>Projetos em desenvolvimento</span><b><Counter value={m.projectsInProgress} /></b><small>{m.dealsLost} venda(s) perdida(s)</small></div>
      </div>
      <Panel title="Funil comercial" code="PIPELINE" className="bi-funnel">
        <ol>
          {funnel.map(([label, v], i) => (
            <li key={label}>
              <span className="f-l">{label}</span>
              <span className="f-bar"><i style={{ width: `${Math.max(v ? 2 : 0, (v / top) * 100)}%` }} /></span>
              <b className="num"><Counter value={v} /></b>
              <small>{i > 0 && funnel[i - 1][1] && v <= funnel[i - 1][1] ? fmtPct(v / funnel[i - 1][1]) : ''}</small>
            </li>
          ))}
        </ol>
      </Panel>
      <div className="bi-sparks">
        {([['lead.found', 'Leads / dia'], ['lead.contacted', 'Contatos / dia'], ['deal.won', 'Vendas / dia'], ['site.delivered', 'Entregas / dia']] as const).map(([t, l]) => (
          <div key={t}><span>{l}</span><Spark data={series(t)} w={180} h={34} /></div>
        ))}
      </div>
    </div>
  );
}
