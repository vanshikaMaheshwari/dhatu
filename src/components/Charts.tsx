// Tiny SVG/CSS charts in the signboard palette. No pie charts, no 3D:
// green for repaired/recycled, marigold-deep for highlights, red only for problems.
import type { ReactNode } from 'react';

export interface Segment { key: string; label: ReactNode; value: number; className: string; detail?: string }

/** One horizontal bar split into segments, with a legend that repeats the numbers. */
export function StackedBar({ segments, label }: { segments: Segment[]; label: string }) {
  const total = segments.reduce((a, s) => a + s.value, 0) || 1;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="stacked-bar" role="img" aria-label={label}>
        {segments.map((s) => s.value > 0 && (
          <span key={s.key} className={`seg ${s.className}`} style={{ width: `${(100 * s.value) / total}%` }} />
        ))}
      </div>
      <ul className="legend">
        {segments.map((s) => (
          <li key={s.key}>
            <span className={`swatch ${s.className}`} aria-hidden="true" />
            <span>{s.label}</span>
            <strong className="num">{Math.round((100 * s.value) / total)}%</strong>
            {s.detail && <span className="helper">{s.detail}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Vertical bars over time (e.g. kg per week). */
export function TimeBars({ points, label, unit }: { points: { x: string; y: number; tick?: string }[]; label: string; unit: string }) {
  const W = 640;
  const H = 180;
  const pad = { l: 44, b: 22, t: 8 };
  const max = Math.max(1, ...points.map((p) => p.y));
  const nice = Math.ceil(max / 10 ** Math.floor(Math.log10(max))) * 10 ** Math.floor(Math.log10(max));
  const bw = (W - pad.l) / Math.max(points.length, 1);
  const y = (v: number) => H - pad.b - ((H - pad.b - pad.t) * v) / nice;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={label}>
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={pad.l} x2={W} y1={y(nice * f)} y2={y(nice * f)} className="grid" />
          <text x={pad.l - 6} y={y(nice * f) + 4} textAnchor="end" className="tick">{Math.round(nice * f)}</text>
        </g>
      ))}
      {points.map((p, i) => (
        <g key={p.x}>
          <rect x={pad.l + i * bw + 2} y={y(p.y)} width={Math.max(bw - 4, 1)} height={H - pad.b - y(p.y)} className="bar">
            <title>{`${p.x}: ${p.y} ${unit}`}</title>
          </rect>
          {p.tick && <text x={pad.l + i * bw + bw / 2} y={H - 6} textAnchor="middle" className="tick">{p.tick}</text>}
        </g>
      ))}
    </svg>
  );
}

/** Horizontal bars, largest first; the top bar is highlighted. */
export function HBars({ rows, unit }: { rows: { key: string; label: ReactNode; value: number }[]; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="hbars">
      {rows.map((r, i) => (
        <li key={r.key}>
          <span className="hbar-label">{r.label}</span>
          <span className="hbar-track"><span className={`hbar-fill${i === 0 ? ' hbar-top' : ''}`} style={{ width: `${(100 * r.value) / max}%` }} /></span>
          <span className="num">{r.value} {unit}</span>
        </li>
      ))}
    </ul>
  );
}
