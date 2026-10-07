"use client";

import { useState } from "react";
import { money } from "../lib/format";

export type PnlPoint = { label: string; net: number; total: number };

/** Cumulative profit and loss across settled rounds, with a hover readout. */
export function PnlChart({ points }: { points: PnlPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 640;
  const height = 180;
  const pad = { top: 16, right: 12, bottom: 22, left: 12 };
  const series = [{ label: "Start", net: 0, total: 0 }, ...points];
  const values = series.map((point) => point.total);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min || 1;
  const x = (index: number) => pad.left + (index / Math.max(1, series.length - 1)) * (width - pad.left - pad.right);
  const y = (value: number) => pad.top + ((max - value) / span) * (height - pad.top - pad.bottom);
  const line = series.map((point, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(point.total).toFixed(1)}`).join(" ");
  const area = `${line} L${x(series.length - 1)},${y(0)} L${x(0)},${y(0)} Z`;
  const last = series[series.length - 1].total;
  const active = hover === null ? null : series[hover];

  return (
    <figure className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-44 w-full overflow-visible"
        role="img"
        aria-label={`Cumulative result ${money(last, { sign: true })} over ${points.length} settled days`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const ratio = (event.clientX - box.left) / box.width;
          setHover(Math.max(0, Math.min(series.length - 1, Math.round(ratio * (series.length - 1)))));
        }}
      >
        <defs>
          <linearGradient id="pnl-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="rgb(200 255 46)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="rgb(200 255 46)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} stroke="rgb(var(--line))" strokeDasharray="4 4" />
        <text x={width - pad.right} y={y(0) - 6} textAnchor="end" className="fill-mute text-xs tabular-nums">
          break even
        </text>
        <path d={area} fill="url(#pnl-fill)" />
        <path d={line} fill="none" stroke="rgb(var(--volt))" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {active && hover !== null ? (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={height - pad.bottom} stroke="rgb(var(--mute))" strokeOpacity={0.5} />
            <circle cx={x(hover)} cy={y(active.total)} r={5} fill="rgb(var(--volt))" stroke="rgb(var(--surface))" strokeWidth={2} />
          </g>
        ) : (
          <circle cx={x(series.length - 1)} cy={y(last)} r={5} fill="rgb(var(--volt))" stroke="rgb(var(--surface))" strokeWidth={2} />
        )}
      </svg>
      {active && hover !== null && hover > 0 ? (
        <div
          className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-xl border border-line bg-night/95 px-3 py-2 text-xs shadow-xl"
          style={{ left: `${(x(hover) / width) * 100}%` }}
        >
          <p className="text-xs font-medium text-mute">{active.label}</p>
          <p className="mt-0.5 text-ink">
            Day {money(active.net, { sign: true })} · total <b>{money(active.total, { sign: true })}</b>
          </p>
        </div>
      ) : null}
    </figure>
  );
}
