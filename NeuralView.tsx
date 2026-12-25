import { useMemo } from 'react';
import { AgentPanel, EventLine } from '../components/AgentPanel';
import { Counter } from '../components/ui';
import { demo } from '../lib/demo';
import { setState, useSource, useStore } from '../lib/store';

export function NeuralView() {
  const selected = useStore((s) => s.selected);
  const mode = useStore((s) => s.mode);
  const conn = useStore((s) => s.conn);
  const src = useSource();
  const online = src.agents.filter((a) => !['offline', 'not_connected'].includes(a.state) && a.id !== 'GUARDIAN').length;
  const recent = useMemo(() => src.events.filter((e) => e.type !== 'heartbeat').slice(-6).reverse(), [src.events]);
  const perMin = useMemo(() => { const t = Date.now() - 60e3; return src.events.filter((e) => new Date(e.ts).getTime() > t).length; }, [src.events]);
  const errors = src.events.filter((e) => e.status === 'error' && Date.now() - new Date(e.ts).getTime() < 36e5).length;
  const resting = mode === 'live' && online === 0;

  return (
    <div className="neural">
      <div className="nv-stats">
        <div><b><Counter value={online} /></b><span>/ 11 agentes ativos</span></div>
        <div><b><Counter value={perMin} /></b><span>eventos / min</span></div>
        <div><b><Counter value={errors} /></b><span>erros 1h</span></div>
        <div><b><Counter value={src.events.length} /></b><span>eventos em memória</span></div>
      </div>

      {resting && !selected && (
        <div className="nv-rest">
          <h2>Inteligência em repouso</h2>
          <p>{conn === 'online'
            ? 'Servidor conectado, mas nenhum agente real enviou sinais ainda. O brilho que você vê é só o GUARDIAN (watchdog) vigiando.'
            : 'Modo real sem servidor conectado. Nada aqui é simulado: sem dados reais, o cérebro fica apagado.'}</p>
          <div className="row">
            <button className="btn primary" onClick={() => demo.start()}>▶ Iniciar DEMO EXPERIENCE</button>
            <button className="btn" onClick={() => setState({ view: 'connect' })}>Conectar agentes</button>
          </div>
        </div>
      )}

      {recent.length > 0 && (
        <div className="nv-ticker" aria-live="polite">
          <ul className="evlist">{recent.map((e) => <EventLine key={e.id} e={e} />)}</ul>
        </div>
      )}

      {selected && <AgentPanel id={selected} />}
      <div className="nv-hint">Arraste para girar · role para zoom · botão direito para mover · clique numa região</div>
    </div>
  );
}
