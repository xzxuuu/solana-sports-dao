"use client";

import { useEffect, useMemo, useState } from "react";
import type { LineHistoryView } from "@dao-bet/shared";
import { api } from "../lib/api";
import { readable } from "../lib/color";
import { americanOdds, money } from "../lib/format";

const RANGES = { "1D": 86_400, "1W": 7 * 86_400 } as const;
/** Volume bar width per range, in seconds. */
const BUCKET = { "1D": 3_600, "1W": 6 * 3_600 } as const;
type Range = keyof typeof RANGES;

/**
 * How a game's line has moved on Polymarket: each side's chance to win over
 * the last day or week, with the lock marked. A favorite sliding is often
 * news (an injury, a lineup) the room should see before it locks.
 */
export function LineChart({
  roundId,
  game,
  lockTs,
  focus,
  initialRange = "1D",
}: {
  roundId: number;
  game: number;
  lockTs: string;
  focus: number;
  initialRange?: Range;
}) {
  // One team at a time, so the axis can zoom to its own range and a few cents of movement is visible.
  const [focused, setFocused] = useState(focus);
  useEffect(() => setFocused(focus), [focus]);
  const [view, setView] = useState<LineHistoryView | null>(null);
  const [error, setError] = useState("");
  const [range, setRange] = useState<Range>(initialRange);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    api
      .history(roundId, game)
      .then((next) => live && setView(next))
      .catch((err: unknown) => live && setError(err instanceof Error ? err.message : "The line didn't load."));
    return () => {
      live = false;
    };
  }, [roundId, game]);

  const series = useMemo(() => {
    if (!view) return [];
    const now = Date.now() / 1000;
    const from = now - RANGES[range];
    return view.sides.map((side, position) => ({
      ...side,
      color: side.teamColor ? readable(side.teamColor) : position === 0 ? "rgb(var(--ice))" : "rgb(var(--gold))",
      points: side.points.filter((point) => point.t >= from),
    }));
  }, [view, range]);

  const volume = useMemo(() => {
    if (!view) return [];
    const from = Date.now() / 1000 - RANGES[range];
    const size = BUCKET[range];
    const buckets = new Map<number, number>();
    for (const hour of view.volume) {
      if (hour.t < from) continue;
      const start = Math.floor(hour.t / size) * size;
      buckets.set(start, (buckets.get(start) ?? 0) + hour.usd);
    }
    return [...buckets.entries()].map(([t, usd]) => ({ t, usd }));
  }, [view, range]);

  if (error) return <p className="py-6 text-center text-xs text-mute">{error}</p>;
  if (!view) return <div className="h-40 animate-pulse rounded-xl bg-raised/40" />;
  // A side can come back with no price history; draw only the sides that have some.
  const drawable = series.filter((side) => side.points.length >= 2);
  if (drawable.length === 0) return <p className="py-6 text-center text-xs text-mute">Not enough trading yet to draw a line.</p>;
  const all = drawable.flatMap((side) => side.points);

  const width = 600;
  const height = 160;
  const pad = { top: 10, right: 44, bottom: 18, left: 4 };
  const t0 = Math.min(...all.map((point) => point.t));
  const t1 = Math.max(...all.map((point) => point.t));
  const x = (t: number) => pad.left + ((t - t0) / Math.max(1, t1 - t0)) * (width - pad.left - pad.right);
  const main = drawable.find((side) => side.index === focused) ?? drawable[0];
  const prices = main.points.map((point) => point.p);
  // Zoom to this team's range, at least 8 points tall so noise doesn't look like a swing.
  const middle = (Math.min(...prices) + Math.max(...prices)) / 2;
  const half = Math.max(0.04, (Math.max(...prices) - Math.min(...prices)) / 2 + 0.015);
  const lo = Math.max(0, Math.min(middle - half, 1 - 2 * half));
  const hi = Math.min(1, lo + 2 * half);
  const y = (p: number) => pad.top + ((hi - p) / (hi - lo)) * (height - pad.top - pad.bottom);
  const levels = [0.2, 0.5, 0.8].map((share) => Math.round((lo + (hi - lo) * share) * 100) / 100);
  const lock = new Date(lockTs).getTime() / 1000;
  const reference = main.points;
  const at = hover === null ? null : reference[hover];
  const size = BUCKET[range];
  const peak = Math.max(1, ...volume.map((bucket) => bucket.usd));
  const traded = volume.reduce((sum, bucket) => sum + bucket.usd, 0);
  const atVolume = at ? (volume.find((bucket) => at.t >= bucket.t && at.t < bucket.t + size)?.usd ?? 0) : 0;
  const volumeHeight = 44;

  return (
    <figure className="mt-1">
      <div className="mb-2 flex items-center justify-between">
        <figcaption className="text-xs text-mute">
          Chance to win on Polymarket · <span className="text-ink">{money(traded, { cents: false })}</span> traded {range === "1D" ? "today" : "this week"}
        </figcaption>
        <div className="flex gap-1">
          {(Object.keys(RANGES) as Range[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setRange(key)}
              aria-pressed={range === key}
              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${range === key ? "bg-raised text-ink" : "text-mute hover:text-ink"}`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>
      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-40 w-full overflow-visible"
          role="img"
          aria-label={drawable.map((side) => `${side.team} ${Math.round((side.points.at(-1)?.p ?? 0) * 100)}%`).join(", ")}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const t = t0 + ((event.clientX - box.left) / box.width) * (t1 - t0);
            let best = 0;
            reference.forEach((point, index) => {
              if (Math.abs(point.t - t) < Math.abs(reference[best].t - t)) best = index;
            });
            setHover(best);
          }}
        >
          {levels.map((level) => (
            <g key={level}>
              <line x1={pad.left} x2={width - pad.right} y1={y(level)} y2={y(level)} stroke="rgb(var(--line))" strokeDasharray="3 4" />
              <text x={width - pad.right + 6} y={y(level) + 4} className="fill-mute text-[10px] tabular-nums">
                {Math.round(level * 100)}%
              </text>
            </g>
          ))}
          {lock >= t0 && lock <= t1 ? (
            <g>
              <line x1={x(lock)} x2={x(lock)} y1={pad.top} y2={height - pad.bottom} stroke="rgb(var(--volt))" strokeOpacity={0.6} strokeDasharray="2 3" />
              <text x={x(lock)} y={height - 4} textAnchor="middle" className="fill-volt text-[10px]">
                lock
              </text>
            </g>
          ) : null}
          <path
            d={`${main.points.map((point, index) => `${index === 0 ? "M" : "L"}${x(point.t).toFixed(1)},${y(point.p).toFixed(1)}`).join(" ")} L${x(main.points.at(-1)!.t)},${height - pad.bottom} L${x(main.points[0].t)},${height - pad.bottom} Z`}
            fill={main.color}
            fillOpacity={0.08}
          />
          <path
            d={main.points.map((point, index) => `${index === 0 ? "M" : "L"}${x(point.t).toFixed(1)},${y(point.p).toFixed(1)}`).join(" ")}
            fill="none"
            stroke={main.color}
            strokeWidth={2.25}
            strokeLinejoin="round"
          />
          {at ? <circle cx={x(at.t)} cy={y(at.p)} r={4} fill={main.color} stroke="rgb(var(--night))" strokeWidth={2} /> : null}
          {at ? <line x1={x(at.t)} x2={x(at.t)} y1={pad.top} y2={height - pad.bottom} stroke="rgb(var(--mute))" strokeOpacity={0.5} /> : null}
        </svg>
        <svg viewBox={`0 0 ${width} ${volumeHeight}`} className="h-11 w-full" aria-label={`${money(traded, { cents: false })} traded`}>
          {volume.map((bucket) => {
            const left = x(Math.max(t0, bucket.t));
            const right = x(Math.min(t1, bucket.t + size));
            const barHeight = Math.max(1, (bucket.usd / peak) * (volumeHeight - 4));
            const active = at !== null && at.t >= bucket.t && at.t < bucket.t + size;
            return (
              <rect
                key={bucket.t}
                x={left + 0.5}
                y={volumeHeight - barHeight}
                width={Math.max(1, right - left - 1)}
                height={barHeight}
                rx={1}
                fill={active ? "rgb(var(--ink))" : "rgb(var(--mute))"}
                fillOpacity={active ? 0.8 : 0.35}
              />
            );
          })}
          <text x={width - pad.right + 6} y={10} className="fill-mute text-[10px] tabular-nums">
            {money(peak, { cents: false })}
          </text>
        </svg>
        {at ? (
          <div
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-line bg-night/95 px-2.5 py-1.5 text-[11px] shadow-xl"
            style={{ left: `${Math.min(85, Math.max(15, (x(at.t) / width) * 100))}%` }}
          >
            <p className="text-mute">{new Date(at.t * 1000).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}</p>
            <p className="flex justify-between gap-3 tabular-nums text-mute">
              <span>Traded{range === "1W" ? " (6h)" : " (1h)"}</span>
              <b className="text-ink">{money(atVolume, { cents: false })}</b>
            </p>
            {drawable.map((side) => {
              const point = side.points.reduce((best, item) => (Math.abs(item.t - at.t) < Math.abs(best.t - at.t) ? item : best), side.points[0]);
              return (
                <p key={side.index} className="flex justify-between gap-3 tabular-nums">
                  <span style={{ color: side.color }}>{side.team}</span>
                  <b>
                    {Math.round(point.p * 100)}% · {americanOdds(point.p)}
                  </b>
                </p>
              );
            })}
          </div>
        ) : null}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-mute">Showing</span>
        {drawable.map((side) => {
          const first = side.points[0]?.p ?? 0;
          const last = side.points.at(-1)?.p ?? 0;
          const cents = Math.round((last - first) * 100);
          const active = side.index === main.index;
          return (
            <button
              key={side.index}
              type="button"
              onClick={() => setFocused(side.index)}
              aria-pressed={active}
              className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 tabular-nums transition ${active ? "border-line bg-raised/60" : "border-transparent opacity-60 hover:opacity-100"}`}
            >
              <span className="h-0.5 w-3 rounded-full" style={{ background: side.color }} />
              <span className="font-semibold">{side.team}</span>
              <span className="text-mute">{Math.round(last * 100)}%</span>
              {cents !== 0 ? <span className={cents > 0 ? "text-volt" : "text-loss"}>{cents > 0 ? "▲" : "▼"}{Math.abs(cents)}¢ {range === "1D" ? "today" : "this week"}</span> : null}
            </button>
          );
        })}
      </div>
    </figure>
  );
}
