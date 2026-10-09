"use client";

import { useState } from "react";
import { ROOM_OPENS_AT_PICKERS, type GameView, type ProposalView } from "@dao-bet/shared";
import { readable } from "../lib/color";
import { americanOdds, chance, compactMoney, conviction, kickoff, multiplier, priceMove } from "../lib/format";
import { Icon } from "./Icon";
import { LineChart } from "./LineChart";
import { TeamBadge } from "./TeamBadge";

const STEP = 5;

export function GameCard({
  game,
  rank,
  isNew = false,
  roundId,
  lockTs,
  crowd,
  pickers,
  roomShown,
  points,
  selected,
  remaining,
  locked,
  onSelect,
  onPoints,
}: {
  game: GameView;
  /** Position on the board, busiest first. */
  rank: number;
  /** Joined the slate later in the day, after betting picked up. */
  isNew?: boolean;
  roundId: number;
  /** When the form locks, marked on the line chart. */
  lockTs: string;
  /** Projected crowd percent per side index. */
  crowd: Map<number, number>;
  /** How many cards are in. The room's lean only means something once a few people have picked. */
  pickers: number;
  /** Whether the room's numbers are shown yet for this day. */
  roomShown: boolean;
  /** Your points per side index. */
  points: Record<string, number>;
  /** Side index you're backing in this game, if any. */
  selected: number | null;
  remaining: number;
  locked: boolean;
  onSelect: (index: number) => void;
  onPoints: (index: number, value: number) => void;
}) {
  const [home, away] = game.sides;
  const mine = selected === null ? 0 : points[String(selected)] ?? 0;
  const chosen = game.sides.find((side) => side.index === selected) ?? null;
  const tint = readable(chosen?.teamColor);
  const max = mine + remaining;
  const [chart, setChart] = useState(false);

  return (
    <article className={`panel relative p-4 transition-colors sm:p-5 ${chosen ? "border-mute/50" : ""}`}>
      <div className="flex items-center justify-between gap-2 text-xs text-mute">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="numeral text-sm text-ink/60">#{rank}</span>
          {isNew ? <span className="rounded bg-volt/15 px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-volt">New</span> : null}
          <span className="whitespace-nowrap">
            <span className="font-semibold text-ink/80">{game.leagueName}</span> · {kickoff(game.gameStart)}
          </span>
          {game.volume > 0 ? <span className="whitespace-nowrap tabular-nums text-ink/60">{compactMoney(game.volume)} traded</span> : null}
        </span>
        <a href={game.polymarketUrl} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 hover:text-ice">
          Polymarket <Icon name="external" className="h-3 w-3" />
        </a>
      </div>

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-2 sm:gap-3">
        <Side side={home} rival={away} crowd={crowd.get(home.index) ?? 0} active={selected === home.index} points={points[String(home.index)] ?? 0} locked={locked} onSelect={onSelect} align="left" />
        <div className="flex flex-col items-center justify-center">
          <span className="text-xs text-mute">vs</span>
        </div>
        <Side side={away} rival={home} crowd={crowd.get(away.index) ?? 0} active={selected === away.index} points={points[String(away.index)] ?? 0} locked={locked} onSelect={onSelect} align="right" />
      </div>

      <Lines home={home} away={away} crowd={crowd} pickers={pickers} roomShown={roomShown} />

      <button
        type="button"
        onClick={() => setChart((open) => !open)}
        aria-expanded={chart}
        className={`mt-3 flex w-full items-center justify-between rounded-xl border px-3 py-2 text-sm font-medium transition ${
          chart ? "border-ice/50 bg-ice/5 text-ice" : "border-line/70 text-ink/80 hover:border-ice/50 hover:text-ice"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Icon name="chart" className="h-4 w-4 shrink-0" />
          <span className="whitespace-nowrap">How the line moved</span>
          <MoveHint home={home} away={away} />
        </span>
        <Icon name="chevron" className={`h-4 w-4 shrink-0 transition-transform ${chart ? "rotate-180" : ""}`} />
      </button>
      {chart ? (
        <div className="mt-2 rounded-xl border border-line/70 bg-night/40 p-3">
          <LineChart roundId={roundId} game={game.game} lockTs={lockTs} focus={selected ?? (home.price >= away.price ? home.index : away.index)} />
        </div>
      ) : null}

      {chosen && !locked ? (
        <div className="mt-4 flex flex-col items-center gap-3 border-t border-line pt-4 sm:flex-row sm:flex-wrap">
          <div className="flex items-center gap-2">
            <StepButton label={`Take ${STEP} points off ${chosen.team}`} icon="minus" disabled={mine <= 0} onClick={() => onPoints(chosen.index, mine - STEP)} />
            <div className="w-[4.5rem] text-center">
              <div key={mine} className="numeral animate-pop text-4xl leading-none" style={{ color: mine > 0 ? tint : undefined }}>
                {mine}
              </div>
              <div className="text-xs font-medium text-mute">{conviction(mine)}</div>
            </div>
            <StepButton label={`Add ${STEP} points to ${chosen.team}`} icon="plus" disabled={remaining <= 0} onClick={() => onPoints(chosen.index, mine + STEP)} />
          </div>
          <div className="flex w-full flex-1 flex-wrap justify-center gap-1.5 sm:w-auto sm:justify-end">
            {[10, 25, 50].map((value) => (
              <QuickChip key={value} active={mine === value} disabled={value > max} onClick={() => onPoints(chosen.index, value)}>
                {value}
              </QuickChip>
            ))}
            <QuickChip active={false} disabled={remaining <= 0} onClick={() => onPoints(chosen.index, max)}>
              +Rest
            </QuickChip>
            <QuickChip active={false} disabled={mine <= 0} onClick={() => onPoints(chosen.index, 0)}>
              Clear
            </QuickChip>
          </div>
          <p className="w-full text-center text-xs leading-relaxed text-mute sm:basis-full sm:text-left">
            {chosen.price >= 0.5
              ? `${chosen.team} are favored at ${chance(chosen.price)}, so a win only pays ${multiplier(chosen.price)}.`
              : `${chosen.team} are the underdog at ${chance(chosen.price)}. A win pays ${multiplier(chosen.price)}, but they usually lose. Back them if you think the market's wrong.`}
          </p>
        </div>
      ) : null}
    </article>
  );
}

function Side({
  side,
  rival,
  crowd,
  active,
  points,
  locked,
  onSelect,
  align,
}: {
  side: ProposalView;
  rival: ProposalView;
  crowd: number;
  active: boolean;
  points: number;
  locked: boolean;
  onSelect: (index: number) => void;
  align: "left" | "right";
}) {
  const tint = readable(side.teamColor);
  const role = side.price > rival.price ? "fav" : side.price < rival.price ? "dog" : "even";
  const moved = priceMove(side.price, side.openPrice);
  return (
    <button
      type="button"
      disabled={locked}
      onClick={() => onSelect(side.index)}
      aria-pressed={active}
      aria-label={`Back ${side.team} over ${side.opponent}. ${role === "fav" ? "Favorite" : role === "dog" ? "Underdog" : "Even"}, market gives ${chance(side.price)}, pays ${multiplier(side.price)}${points > 0 ? `. Your points: ${points}` : ""}${crowd > 0 ? `. Crowd: ${crowd.toFixed(0)}%` : ""}`}
      className={`group relative flex min-w-0 flex-col gap-3 rounded-xl border p-3 text-left transition sm:flex-row sm:items-center ${
        align === "right" ? "items-end text-right sm:flex-row-reverse" : "items-start"
      } ${active ? "" : "border-line/70 hover:border-mute/50 hover:bg-raised/40"}`}
      style={active ? { borderColor: tint, background: `${tint}14` } : undefined}
    >
      <TeamBadge logo={side.teamLogo} abbr={side.teamAbbr} color={side.teamColor} size="lg" />
      <div className={`min-w-0 ${align === "right" ? "sm:text-right" : ""}`}>
        <div className="line-clamp-2 break-words font-display text-xl font-black uppercase leading-[1.05] sm:text-[28px] sm:leading-none">{side.team}</div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5" style={{ justifyContent: align === "right" ? "flex-end" : undefined }}>
          <span
            className={`rounded px-1.5 py-0.5 font-display text-[13px] font-black uppercase tracking-wide tabular-nums ${
              role === "fav" ? "bg-ice/15 text-ice" : role === "dog" ? "bg-gold/15 text-gold" : "bg-raised text-mute"
            }`}
          >
            {role === "fav" ? "Fav" : role === "dog" ? "Dog" : "Even"} {americanOdds(side.price)}
          </span>
          {moved ? (
            <span className={`text-xs font-semibold tabular-nums ${side.price > side.openPrice ? "text-volt" : "text-loss"}`} title="Since the slate opened">
              {moved}
            </span>
          ) : null}
        </div>
        <div className="mt-1.5 text-xs tabular-nums text-mute">
          <span className="block whitespace-nowrap sm:inline">{chance(side.price)} to win</span>
          <span className="block whitespace-nowrap sm:inline">
            <span className="hidden sm:inline"> · </span>pays {multiplier(side.price)}
          </span>
          {side.teamRecord ? <span className="hidden whitespace-nowrap sm:block">Record {side.teamRecord}</span> : null}
        </div>
      </div>
      {points > 0 ? (
        <span
          className={`absolute -top-2.5 ${align === "right" ? "-left-2.5" : "-right-2.5"} numeral grid h-7 min-w-7 place-items-center rounded-full px-1.5 text-sm text-night`}
          style={{ background: tint }}
        >
          {points}
        </span>
      ) : null}
    </button>
  );
}

/**
 * The market's line next to the room's lean, on the same scale. Where they
 * disagree is the room's whole bet: agreeing with the market just buys the
 * favorite at a fair price.
 */
const MIN_PICKERS_FOR_CALLOUT = 3;

function Lines({ home, away, crowd, pickers, roomShown }: { home: ProposalView; away: ProposalView; crowd: Map<number, number>; pickers: number; roomShown: boolean }) {
  const marketTotal = home.price + away.price || 1;
  const market = home.price / marketTotal;
  const a = crowd.get(home.index) ?? 0;
  const b = crowd.get(away.index) ?? 0;
  const room = a + b > 0 ? a / (a + b) : null;
  // How much further the room leans to one side than the market does, in points of probability.
  const gap = room === null ? 0 : Math.round((room - market) * 100);
  const backs = gap > 0 ? home : away;
  return (
    <div className="mt-4 space-y-2">
      <Bar label="Market" left={market} tone="ice" />
      {roomShown ? (
        <Bar label="Room" left={room} tone="flare" />
      ) : (
        <p className="pt-1 text-xs text-mute">The room&apos;s lean opens once {ROOM_OPENS_AT_PICKERS} people have picked.</p>
      )}
      {roomShown && room !== null && pickers >= MIN_PICKERS_FOR_CALLOUT && Math.abs(gap) >= 10 ? (
        <p className="pt-1 text-xs text-mute">
          The room likes {backs.team} <b className="text-flare">{Math.abs(gap)} points</b> more than the market does
          {backs.price < 0.5 ? ", an underdog pick." : "."}
        </p>
      ) : null}
    </div>
  );
}

function Bar({ label, left, tone }: { label: string; left: number | null; tone: "ice" | "flare" }) {
  const color = tone === "ice" ? "bg-ice" : "bg-flare";
  // Round one side and derive the other, so the pair always reads as 100%.
  const leftPct = left === null ? null : Math.round(left * 100);
  const text = tone === "ice" ? "text-ice" : "text-flare";
  return (
    <div className="grid grid-cols-[2.25rem_1fr_3.5rem_1fr_2.25rem] items-center gap-2 text-xs tabular-nums">
      <span className={`text-left ${left !== null && left > 0.5 ? `font-semibold ${text}` : "text-mute"}`}>{leftPct === null ? "—" : `${leftPct}%`}</span>
      <div className="flex h-1.5 justify-end overflow-hidden rounded-l-full bg-raised">
        <div className={`h-full ${color} transition-[width] duration-500`} style={{ width: `${left === null ? 0 : left * 100}%`, opacity: left !== null && left > 0.5 ? 1 : 0.45 }} />
      </div>
      <span className="text-center text-xs text-mute">{label}</span>
      <div className="flex h-1.5 overflow-hidden rounded-r-full bg-raised">
        <div className={`h-full ${color} transition-[width] duration-500`} style={{ width: `${left === null ? 0 : (1 - left) * 100}%`, opacity: left !== null && left < 0.5 ? 1 : 0.45 }} />
      </div>
      <span className={`text-right ${left !== null && left < 0.5 ? `font-semibold ${text}` : "text-mute"}`}>{leftPct === null ? "—" : `${100 - leftPct}%`}</span>
    </div>
  );
}

/** The biggest move since the slate opened, so a shifting line is visible before anyone opens the chart. */
function MoveHint({ home, away }: { home: ProposalView; away: ProposalView }) {
  const mover = Math.abs(home.price - home.openPrice) >= Math.abs(away.price - away.openPrice) ? home : away;
  const cents = Math.round((mover.price - mover.openPrice) * 100);
  if (cents === 0) return null;
  return (
    <span className={`min-w-0 truncate text-xs tabular-nums ${cents > 0 ? "text-volt" : "text-loss"}`}>
      {mover.teamAbbr} {cents > 0 ? "▲" : "▼"}
      {Math.abs(cents)}¢ since open
    </span>
  );
}

function StepButton({ label, icon, disabled, onClick }: { label: string; icon: "plus" | "minus"; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid h-11 w-11 place-items-center rounded-full border border-line text-ink transition hover:border-volt hover:text-volt active:scale-90 disabled:opacity-30 disabled:hover:border-line disabled:hover:text-ink"
    >
      <Icon name={icon} className="h-5 w-5" strokeWidth={2.5} />
    </button>
  );
}

function QuickChip({ children, active, disabled, onClick }: { children: React.ReactNode; active: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-[13px] font-semibold tabular-nums transition disabled:opacity-30 ${
        active ? "border-volt text-volt" : "border-line text-ink hover:border-mute/60"
      }`}
    >
      {children}
    </button>
  );
}
