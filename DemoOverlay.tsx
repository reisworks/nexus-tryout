import { useEffect } from 'react';
import { demo, STEPS, DEMO_CLIENT } from '../lib/demo';
import { useStore } from '../lib/store';
import { Counter, fmtBRL } from './ui';

export function DemoOverlay() {
  const ctl = useStore((s) => s.demoCtl);
  const metrics = useStore((s) => s.demo.metrics);
  const step = STEPS[ctl.step];
  const view = useStore((s) => s.view);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      if (e.code === 'Space') { e.preventDefault(); demo.toggle(); }
      if (e.key === 'ArrowRight') demo.next();
      if (e.key === 'ArrowLeft') demo.prev();
      if (e.key === 'Escape') demo.stop();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  return (
    <>
      <div className="demo-banner" role="status">
        <span className="blink" /> DEMO EXPERIENCE · SIMULAÇÃO — todos os dados são fictícios e não representam a operação real
      </div>

      {view === 'neural' && <div className="demo-caption" key={ctl.step}>
        <div className="dc-n">ETAPA {String(ctl.step + 1).padStart(2, '0')} / {STEPS.length}</div>
        <h2>{ctl.finished ? 'Jornada completa' : step.title}</h2>
        <p>{ctl.finished ? `${DEMO_CLIENT}: do primeiro sinal ao lucro registrado, com duas aprovações humanas no caminho.` : step.caption}</p>
        {metrics && (
          <div className="dc-counters">
            <div><b><Counter value={metrics.leadsFound} /></b><span>leads</span></div>
            <div><b><Counter value={metrics.dealsWon} /></b><span>vendas</span></div>
            <div><b><Counter value={metrics.revenue} format={fmtBRL} /></b><span>faturamento</span></div>
            <div><b><Counter value={metrics.profit} format={fmtBRL} /></b><span>lucro</span></div>
          </div>
        )}
      </div>}

      <div className="demo-ctl">
        <div className="dctl-steps" role="tablist" aria-label="Etapas da demonstração">
          {STEPS.map((s, i) => (
            <button key={s.title} role="tab" aria-selected={i === ctl.step} title={`${i + 1}. ${s.title}`} className={i < ctl.step ? 'done' : i === ctl.step ? 'cur' : ''} onClick={() => demo.goto(i)}>
              <i style={i === ctl.step ? { width: `${ctl.stepProgress * 100}%` } : undefined} />
            </button>
          ))}
        </div>
        <div className="dctl-row">
          <button className="btn icon" onClick={() => demo.prev()} aria-label="Etapa anterior">⏮</button>
          <button className="btn icon primary" onClick={() => demo.toggle()} aria-label={ctl.playing ? 'Pausar' : 'Continuar'}>{ctl.playing ? '❚❚' : '▶'}</button>
          <button className="btn icon" onClick={() => demo.next()} aria-label="Próxima etapa">⏭</button>
          <button className="btn icon" onClick={() => demo.restart()} aria-label="Reiniciar">↺</button>
          <div className="speed" role="group" aria-label="Velocidade">
            {[0.5, 1, 2, 4].map((x) => <button key={x} className={ctl.speed === x ? 'on' : ''} onClick={() => demo.speed(x)}>{x}×</button>)}
          </div>
          <span className="dctl-title">{String(ctl.step + 1).padStart(2, '0')} · {ctl.finished ? 'Jornada completa' : step.title}</span>
          <button className="btn sm" onClick={() => demo.stop()}>Sair da demo</button>
        </div>
      </div>
    </>
  );
}
