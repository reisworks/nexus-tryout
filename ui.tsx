import { useEffect, useRef, useState, type ReactNode } from 'react';

export const fmtBRL = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: v % 1 ? 2 : 0 });
export const fmtNum = (v: number) => v.toLocaleString('pt-BR');
export const fmtPct = (v: number | null) => (v == null ? '—' : `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`);
export const fmtDur = (ms: number | null | undefined) => {
  if (ms == null) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60e3) return `${(ms / 1000).toFixed(1)} s`;
  if (ms < 36e5) return `${Math.round(ms / 60e3)} min`;
  if (ms < 864e5) return `${(ms / 36e5).toFixed(1)} h`;
  return `${(ms / 864e5).toFixed(1)} d`;
};
export const fmtTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
export const fmtAgo = (iso: string | null | undefined) => {
  if (!iso) return 'nunca';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 5) return 'agora'; if (s < 60) return `há ${s}s`; if (s < 3600) return `há ${Math.round(s / 60)} min`; if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return `há ${Math.round(s / 86400)} d`;
};

/** Painel holográfico com cantos chanfrados e cabeçalho técnico. */
export function Panel({ title, code, children, className = '', right }: { title?: ReactNode; code?: string; children: ReactNode; className?: string; right?: ReactNode }) {
  return (
    <section className={`holo ${className}`}>
      <i className="c tl" /><i className="c tr" /><i className="c bl" /><i className="c br" />
      {title && (
        <header className="holo-h">
          <span className="holo-title">{title}</span>
          {code && <span className="holo-code">{code}</span>}
          <span className="holo-right">{right}</span>
        </header>
      )}
      <div className="holo-b">{children}</div>
    </section>
  );
}

/** Número que conta suavemente até o novo valor. */
export function Counter({ value, format = fmtNum, duration = 900 }: { value: number; format?: (v: number) => string; duration?: number }) {
  const [v, setV] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now(); const a = from.current; const b = value;
    if (a === b) return;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / duration); const e = 1 - Math.pow(1 - k, 3);
      const cur = a + (b - a) * e; setV(cur); from.current = cur;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <span className="num">{format(Number.isInteger(value) ? Math.round(v) : v)}</span>;
}

export function Spark({ data, w = 120, h = 28, color = 'var(--cyan)' }: { data: number[]; w?: number; h?: number; color?: string }) {
  if (!data.length) return <svg width={w} height={h} className="spark"><line x1="0" x2={w} y1={h - 1} y2={h - 1} stroke="currentColor" opacity=".2" /></svg>;
  const max = Math.max(1, ...data);
  const pts = data.map((d, i) => `${(i / Math.max(1, data.length - 1)) * w},${h - 2 - (d / max) * (h - 4)}`).join(' ');
  return (
    <svg width={w} height={h} className="spark" aria-hidden>
      <polyline points={`0,${h} ${pts} ${w},${h}`} fill={color} opacity=".08" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.2" />
    </svg>
  );
}

export function Ring({ value, size = 64, label }: { value: number; size?: number; label?: string }) {
  const r = size / 2 - 4; const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="ring" role="img" aria-label={label}>
      <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(56,217,255,.15)" strokeWidth="2" fill="none" />
      <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--cyan)" strokeWidth="2" fill="none" strokeDasharray={`${c * Math.max(0, Math.min(1, value))} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} strokeLinecap="round" />
    </svg>
  );
}

export function StateDot({ state }: { state: string }) { return <i className={`dot st-${state}`} aria-hidden />; }

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-glyph" aria-hidden><span /><span /><span /></div>
      <b>{title}</b>
      {children && <div className="empty-t">{children}</div>}
    </div>
  );
}

export const STATUS_LABEL: Record<string, string> = {
  online: 'Online', offline: 'Offline', processing: 'Processando', awaiting_config: 'Aguardando configuração', failed: 'Com falha', recovering: 'Em recuperação',
};
