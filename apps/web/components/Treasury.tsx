"use client";

import { useMemo, useState } from "react";
import { SPORT_LABELS, type TreasuryDay, type TreasuryView } from "@dao-bet/shared";
import { money, openPotUsd, shortDate, sol, usdc } from "../lib/format";
import { dayRows } from "../lib/treasuryDays";
import { CountIn, Reveal, useInView } from "./Motion";
import { PointsRing } from "./PointsRing";

/** The shared side of winnings: what the treasury holds, bets, and has paid back. */
export function TreasuryPanel({ treasury }: { treasury: TreasuryView | null }) {
  const totals = treasury?.totals;
  const balance = treasury ? sol(treasury.treasuryLamports) : 0;
  const pot = treasury ? openPotUsd(treasury) : 0;
  const staked = totals ? usdc(totals.stakedUsdc) : 0;
  const returned = totals ? usdc(totals.returnedUsdc) : 0;
  const net = returned - staked;
  const graded = totals ? totals.linesWon + totals.linesLost : 0;

  return (
    <section aria-labelledby="treasury-title">
      <Reveal className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Shared by every holder</p>
          <h2 id="treasury-title" className="mt-1 font-display text-5xl font-black uppercase leading-none">
            The treasury
          </h2>
        </div>
        {treasury && treasury.solUsd > 0 ? <p className="text-xs text-mute">SOL at {money(treasury.solUsd)}</p> : null}
      </Reveal>

      <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-4">
        <Tile label="In the treasury" note={treasury && treasury.solUsd > 0 ? money(balance * treasury.solUsd, { cents: false }) : undefined}>
          {treasury ? <CountIn value={balance} format={(n) => `${n.toFixed(1)} SOL`} /> : "—"}
        </Tile>
        <Tile label="Tonight's pot" note={pot > 0 && balance > 0 && treasury && sol(treasury.dailyFeeLamports) > 0 ? `${Math.floor(balance / sol(treasury.dailyFeeLamports))} days of runway` : undefined}>
          {pot > 0 ? <CountIn value={pot} format={(n) => money(n, { cents: false })} /> : "—"}
        </Tile>
        <Tile label="Paid back" note={staked > 0 ? `on ${money(staked, { cents: false })} bet` : "after the first day grades"} accent={staked > 0 ? "text-volt" : "text-mute"}>
          {staked > 0 ? <CountIn value={returned} format={(n) => money(n, { cents: false })} /> : "—"}
        </Tile>
        <Tile label="Net" note={staked > 0 ? `${net >= 0 ? "+" : ""}${Math.round((net / staked) * 100)}% on stakes` : undefined} accent={net > 0 ? "text-volt" : net < 0 ? "text-loss" : "text-mute"}>
          {staked > 0 ? <CountIn value={Math.abs(net)} format={(n) => `${net < 0 ? "−" : net > 0 ? "+" : ""}${money(n, { cents: false })}`} /> : "—"}
        </Tile>
      </div>

      <Reveal className="panel mt-6 p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-display text-2xl font-black uppercase">
            Every day&apos;s bet
            {(treasury?.days.length ?? 0) >= 60 ? <span className="ml-2 align-middle text-xs font-medium normal-case text-mute">last 60 days</span> : null}
          </h3>
          <Legend />
        </div>
        <DayChart days={treasury?.days ?? []} />
      </Reveal>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Reveal className="panel p-5 sm:p-6" delay={0}>
          <h3 className="font-display text-2xl font-black uppercase">Where wins went</h3>
          <SplitCard toHolders={totals ? usdc(totals.toHoldersUsdc) : 0} toTreasury={totals ? usdc(totals.toTreasuryUsdc) : 0} />
        </Reveal>
        <Reveal className="panel p-5 sm:p-6" delay={90}>
          <h3 className="font-display text-2xl font-black uppercase">The record</h3>
          <RecordCard
            won={totals?.linesWon ?? 0}
            lost={totals?.linesLost ?? 0}
            winningDays={totals?.winningDays ?? 0}
            gradedDays={totals?.gradedDays ?? 0}
            multiple={totals?.avgWinMultiple ?? 0}
          />
        </Reveal>
        <Reveal className="panel p-5 sm:p-6" delay={180}>
          <h3 className="font-display text-2xl font-black uppercase">By sport</h3>
          <SportCard rows={treasury?.sports ?? []} />
        </Reveal>
      </div>
      {graded === 0 ? <p className="mt-4 text-sm text-mute">The first results show up once the first day&apos;s games finish.</p> : null}
    </section>
  );
}

function Tile({ label, note, accent = "", children }: { label: string; note?: string; accent?: string; children: React.ReactNode }) {
  return (
    <div className="bg-surface px-5 py-6">
      <p className="eyebrow">{label}</p>
      <p className={`numeral mt-2 text-4xl leading-none sm:text-5xl ${accent}`}>{children}</p>
      <p className="mt-2 h-4 text-xs text-mute">{note ?? ""}</p>
    </div>
  );
}

function Legend() {
  return (
    <div className="flex items-center gap-4 text-xs text-mute">
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-sm bg-mute/40" /> Bet
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-sm bg-volt" /> Paid back
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-0.5 w-4 rounded-full bg-ice" /> Running net
      </span>
    </div>
  );
}

/** Ghost bars for the empty chart, so the frame reads as a chart waiting for data. */
const GHOST = [40, 62, 30, 75, 50, 88, 44, 66, 58, 80, 36, 70];

/** Bet vs paid back per day, with the running net as a line through every day. */
function DayChart({ days }: { days: TreasuryDay[] }) {
  const { ref, shown } = useInView<HTMLDivElement>({ threshold: 0.3 });
  const [hover, setHover] = useState<number | null>(null);
  const rows = useMemo(() => dayRows(days), [days]);

  if (rows.length === 0) {
    return (
      <div className="relative mt-6 h-56" aria-hidden>
        <div className="flex h-full items-end gap-2 opacity-[0.05]">
          {GHOST.map((height, index) => (
            <div key={index} className="flex-1 rounded-t-md bg-mute" style={{ height: `${height}%` }} />
          ))}
        </div>
        <div className="absolute inset-0 grid place-content-center text-center">
          <p className="font-display text-2xl font-black uppercase text-mute">No results yet</p>
          <p className="mt-1 text-xs text-mute">Each day shows up here once its games finish.</p>
        </div>
      </div>
    );
  }

  const top = Math.max(1, ...rows.map((row) => Math.max(row.stake, row.back)));
  const nets = rows.map((row) => row.net);
  const low = Math.min(0, ...nets);
  const high = Math.max(0, ...nets);
  const span = high - low || 1;
  const step = 100 / rows.length;
  // Percent down the plot, with break-even at the top when nothing is up.
  const yOf = (value: number) => ((high - value) / span) * 100;
  const xOf = (index: number) => index * step + step / 2;
  // The net line starts at break-even on the left edge and runs through each day's net.
  const path = [`M0,${yOf(0)}`, ...rows.map((row, index) => `L${xOf(index)},${yOf(row.net)}`)].join(" ");
  const active = hover === null ? null : rows[hover];

  return (
    <div ref={ref} className="relative mt-6">
      <div className="relative h-56" onMouseLeave={() => setHover(null)}>
        <div className="absolute inset-x-0 border-t border-dashed border-line" style={{ top: `${yOf(0)}%` }} aria-hidden />
        <span className="absolute right-0 -translate-y-full pr-1 text-[10px] text-mute" style={{ top: `${yOf(0)}%` }}>
          break even
        </span>
        <div className="absolute inset-0 flex items-end gap-[3px] sm:gap-1.5">
          {rows.map((row, index) => (
            <button
              key={row.day.roundId}
              type="button"
              className={`group relative flex h-full flex-1 items-end justify-center rounded-md transition-colors ${hover === index ? "bg-raised/50" : ""}`}
              onMouseEnter={() => setHover(index)}
              onFocus={() => setHover(index)}
              aria-label={`Day ${row.day.roundId}, ${shortDate(row.day.endTs)}: bet ${money(row.stake)}, ${row.open ? "still running" : `paid back ${money(row.back)}`}`}
            >
              <span
                className={`absolute bottom-0 w-[70%] rounded-t-md transition-[height] duration-700 ease-out ${row.open ? "border border-dashed border-mute/70 bg-mute/10" : "bg-mute/40"}`}
                style={{ height: shown ? `${(row.stake / top) * 100}%` : "0%", transitionDelay: `${index * 30}ms` }}
              />
              <span
                className="absolute bottom-0 w-[40%] rounded-t-md bg-volt transition-[height] duration-700 ease-out"
                style={{ height: shown ? `${(row.back / top) * 100}%` : "0%", transitionDelay: `${150 + index * 30}ms` }}
              />
            </button>
          ))}
        </div>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          <path
            d={path}
            fill="none"
            stroke="rgb(var(--ice))"
            strokeWidth={2}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            className={`transition-opacity duration-1000 ${shown ? "opacity-100" : "opacity-0"}`}
          />
        </svg>
        {rows.map((row, index) => (
          <span
            key={`dot-${row.day.roundId}`}
            className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full transition-opacity duration-1000"
            style={{
              left: `${xOf(index)}%`,
              top: `${yOf(row.net)}%`,
              background: "rgb(var(--ice))",
              border: "2px solid rgb(var(--night))",
              opacity: shown ? 1 : 0,
            }}
          />
        ))}
        {active && hover !== null ? (
          <div
            className="pointer-events-none absolute -top-2 z-10 w-48 -translate-x-1/2 -translate-y-full rounded-xl border border-line bg-night/95 px-3 py-2 text-xs shadow-xl"
            style={{ left: `${Math.min(88, Math.max(12, xOf(hover)))}%` }}
          >
            <p className="font-medium text-mute">
              #{active.day.roundId} · {shortDate(active.day.endTs)}
            </p>
            <p className="mt-1 flex justify-between">
              <span className="text-mute">{active.day.status === "open" ? "Tonight's bet" : "Bet"}</span> <b>{money(active.stake)}</b>
            </p>
            <p className="flex justify-between">
              <span className="text-mute">Paid back</span> <b className="text-volt">{active.open ? "running" : money(active.back)}</b>
            </p>
            <p className="flex justify-between">
              <span className="text-mute">Lines</span>
              <b>
                {active.day.won}–{active.day.lost}
                {active.day.void ? ` · ${active.day.void} push` : ""}
              </b>
            </p>
            <p className="mt-1 flex justify-between border-t border-line pt-1">
              <span className="text-mute">Running net</span> <b className={active.net >= 0 ? "text-ice" : "text-loss"}>{money(active.net, { sign: true })}</b>
            </p>
          </div>
        ) : null}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-mute">
        <span>{shortDate(rows[0].day.endTs)}</span>
        {rows.length > 1 ? <span>{shortDate(rows[rows.length - 1].day.endTs)}</span> : null}
      </div>
    </div>
  );
}

function SplitCard({ toHolders, toTreasury }: { toHolders: number; toTreasury: number }) {
  const total = toHolders + toTreasury;
  const holderShare = total > 0 ? (toHolders / total) * 100 : 90;
  return (
    <div className="mt-5 flex items-center gap-5">
      <PointsRing
        size={128}
        slices={[
          { key: "holders", value: holderShare, color: "rgb(var(--volt))", label: "Holders" },
          { key: "treasury", value: 100 - holderShare, color: "rgb(var(--ice))", label: "Back to the treasury" },
        ]}
      >
        <div>
          <p className="numeral text-2xl leading-none">{total > 0 ? money(total, { cents: false }) : "90/10"}</p>
          <p className="text-[11px] text-mute">{total > 0 ? "came back" : "the split"}</p>
        </div>
      </PointsRing>
      <ul className="flex-1 space-y-3 text-sm">
        <li>
          <p className="flex items-center gap-2 text-mute">
            <span className="h-2.5 w-2.5 rounded-full bg-volt" /> Every holder
          </p>
          <p className="numeral text-2xl">{total > 0 ? money(toHolders, { cents: false }) : "90%"}</p>
        </li>
        <li>
          <p className="flex items-center gap-2 text-mute">
            <span className="h-2.5 w-2.5 rounded-full bg-ice" /> Back to the treasury
          </p>
          <p className="numeral text-2xl">{total > 0 ? money(toTreasury, { cents: false }) : "10%"}</p>
        </li>
      </ul>
    </div>
  );
}

function RecordCard({ won, lost, winningDays, gradedDays, multiple }: { won: number; lost: number; winningDays: number; gradedDays: number; multiple: number }) {
  const graded = won + lost;
  const rate = graded > 0 ? (won / graded) * 100 : 0;
  return (
    <div className="mt-5 flex items-center gap-5">
      <PointsRing
        size={128}
        slices={
          graded > 0
            ? [
                { key: "won", value: rate, color: "rgb(var(--volt))", label: "Won" },
                { key: "lost", value: 100 - rate, color: "rgb(var(--loss) / 0.7)", label: "Lost" },
              ]
            : []
        }
      >
        <div>
          <p className="numeral text-3xl leading-none">{graded > 0 ? `${Math.round(rate)}%` : "—"}</p>
          <p className="text-[11px] text-mute">lines hit</p>
        </div>
      </PointsRing>
      <dl className="flex-1 space-y-2 text-sm">
        <Stat label="Lines" value={graded > 0 ? `${won}–${lost}` : "—"} />
        <Stat label="Winning days" value={gradedDays > 0 ? `${winningDays} of ${gradedDays}` : "—"} />
        <Stat label="Avg. win pays" value={multiple > 0 ? `${multiple.toFixed(2)}×` : "—"} />
      </dl>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between border-b border-line/50 pb-2">
      <dt className="text-mute">{label}</dt>
      <dd className="numeral text-xl">{value}</dd>
    </div>
  );
}

function SportCard({ rows }: { rows: TreasuryView["sports"] }) {
  const { ref, shown } = useInView<HTMLUListElement>({ threshold: 0.4 });
  if (rows.length === 0) {
    return <p className="mt-5 text-sm text-mute">Each sport&apos;s results show up here once its games finish.</p>;
  }
  const returns = rows.map((row) => {
    const staked = usdc(row.stakedUsdc);
    return staked > 0 ? (usdc(row.returnedUsdc) - staked) / staked : 0;
  });
  const scale = Math.max(0.25, ...returns.map(Math.abs));
  return (
    <ul ref={ref} className="mt-5 space-y-4">
      {rows.map((row, index) => {
        const roi = returns[index];
        const width = (Math.abs(roi) / scale) * 50;
        return (
          <li key={row.sport}>
            <div className="flex items-baseline justify-between text-sm">
              <span className="font-display text-lg font-black uppercase">{SPORT_LABELS[row.sport] ?? row.sport}</span>
              <span className="text-mute">
                {row.won}–{row.lost} · <b className={roi >= 0 ? "text-volt" : "text-loss"}>{`${roi >= 0 ? "+" : "−"}${Math.abs(Math.round(roi * 100))}%`}</b>
              </span>
            </div>
            <div className="relative mt-1.5 h-2 rounded-full bg-raised">
              <span className="absolute inset-y-0 left-1/2 w-px bg-mute/40" />
              <span
                className={`absolute inset-y-0 rounded-full transition-[width] duration-700 ease-out ${roi >= 0 ? "left-1/2 bg-volt" : "right-1/2 bg-loss/70"}`}
                style={{ width: shown ? `${width}%` : "0%", transitionDelay: `${index * 100}ms` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
