import { useEffect, useRef } from 'react';
import { Brain } from '../three/Brain';
import { getState, onCamera, onEvent, setState, useStore } from '../lib/store';
import { STATE_LEVEL } from '../lib/agents';
import type { NCEvent } from '../lib/types';

let brainRef: Brain | null = null;
export const getBrain = () => brainRef;

function visualize(b: Brain, ev: NCEvent) {
  const err = ev.status === 'error';
  if (ev.type === 'heartbeat') { b.pulse(ev.source, ev.target ?? 'GUARDIAN', { intensity: 0.25, speed: 1.6, color: '#3fbfe0' }); return; }
  const color = err ? '#ff4d6d' : ev.type.startsWith('approval') ? '#ffffff' : ev.type === 'payment.received' || ev.type === 'deal.won' ? '#f5fdff' : undefined;
  const intensity = err ? 1.2 : ev.type === 'payment.received' || ev.type === 'deal.won' || ev.type === 'site.delivered' ? 1.6 : 1;
  if (ev.target && ev.target !== ev.source) b.pulse(ev.source, ev.target, { color, intensity });
  else b.ripple(ev.source, intensity);
  if (ev.type === 'payment.received' || ev.type === 'site.delivered' || ev.type === 'deal.won') { b.ripple('CORE', 1.4); b.ripple(ev.source, 1.4); }
}

export function BrainStage() {
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const settings = useStore((s) => s.settings);
  const selected = useStore((s) => s.selected);
  const view = useStore((s) => s.view);
  const mode = useStore((s) => s.mode);
  const agents = useStore((s) => (s.mode === 'demo' ? s.demo.agents : s.live.agents));

  useEffect(() => {
    let b: Brain;
    try {
      b = new Brain(host.current!, labels.current!, { ...getState().settings, onSelect: (id) => setState({ selected: id }) });
    } catch (e) {
      host.current!.innerHTML = '<div class="nogl">WebGL indisponível neste dispositivo. Todas as outras telas continuam funcionando.</div>';
      return;
    }
    brainRef = b;
    const off1 = onEvent((ev, m) => { if (m === getState().mode) visualize(b, ev); });
    const off2 = onCamera((t, o) => b.flyTo(t, o));
    return () => { off1(); off2(); b.dispose(); brainRef = null; };
  }, []);

  useEffect(() => { brainRef?.setOptions(settings); }, [settings]);
  useEffect(() => { brainRef?.select(selected); }, [selected]);
  useEffect(() => { brainRef?.setBackground(view !== 'neural'); }, [view]);
  useEffect(() => {
    const lv: Record<string, number> = {}; const st: Record<string, string> = {};
    for (const a of agents) { lv[a.id] = (STATE_LEVEL[a.state] ?? 0) + Math.min(0.25, a.kpi.events24h / 400); st[a.id] = a.state; }
    brainRef?.setBaseLevels(lv); brainRef?.setLabelStates(st);
  }, [agents, mode]);

  return (
    <div className="stage" aria-label="Cérebro neural 3D: arraste para girar, role para zoom, clique numa região para ver o agente">
      <div ref={host} className="stage-gl" />
      <div ref={labels} className="stage-labels" />
      <div className="stage-vignette" />
    </div>
  );
}
