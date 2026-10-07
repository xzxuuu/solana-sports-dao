"use client";

import type { GameView, ProposalView } from "@dao-bet/shared";
import { readable } from "../lib/color";
import { chance, conviction, kickoff, multiplier } from "../lib/format";
import { Icon } from "./Icon";
import { TeamBadge } from "./TeamBadge";

const STEP = 5;

export function GameCard({
  game,
  crowd,
  points,
  selected,
  remaining,
  locked,
  onSelect,
  onPoints,
}: {
  game: GameView;
  /** Projected crowd percent per side index. */
  crowd: Map<number, number>;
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

  return (
    <article className={`panel relative p-4 transition-colors sm:p-5 ${chosen ? "border-mute/50" : ""}`}>
      <div className="flex items-center justify-between gap-2 text-xs text-mute">
        <span>
          <span className="font-semibold text-ink/80">{game.leagueName}</span> · {kickoff(game.gameStart)}
        </span>
        <a href={game.polymarketUrl} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 hover:text-ice">
          Market <Icon name="external" className="h-3 w-3" />
        </a>
      </div>

      <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-stretch gap-2 sm:gap-3">
        <Side side={home} crowd={crowd.get(home.index) ?? 0} active={selected === home.index} points={points[String(home.index)] ?? 0} locked={locked} onSelect={onSelect} align="left" />
        <div className="flex flex-col items-center justify-center">
          <span className="text-xs text-mute/70">vs</span>
        </div>
        <Side side={away} crowd={crowd.get(away.index) ?? 0} active={selected === away.index} points={points[String(away.index)] ?? 0} locked={locked} onSelect={onSelect} align="right" />
      </div>

      <CrowdSplit home={home} away={away} crowd={crowd} />

      {chosen && !locked ? (
        <div className="mt-4 flex flex-col items-center gap-3 border-t border-line pt-4 sm:flex-row">
          <div className="flex items-center gap-2">
            <StepButton label={`Take ${STEP} points off ${chosen.team}`} icon="minus" disabled={mine <= 0} onClick={() => onPoints(chosen.index, mine - STEP)} />
            <div className="w-[4.5rem] text-center">
              <div key={mine} className="numeral animate-pop text-4xl leading-none" style={{ color: mine > 0 ? tint : undefined }}>
                {mine}
              </div>
              <div className="text-[11px] font-medium text-mute">{conviction(mine)}</div>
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
        </div>
      ) : null}
    </article>
  );
}

function Side({
  side,
  crowd,
  active,
  points,
  locked,
  onSelect,
  align,
}: {
  side: ProposalView;
  crowd: number;
  active: boolean;
  points: number;
  locked: boolean;
  onSelect: (index: number) => void;
  align: "left" | "right";
}) {
  const tint = readable(side.teamColor);
  return (
    <button
      type="button"
      disabled={locked}
      onClick={() => onSelect(side.index)}
      aria-pressed={active}
      aria-label={`Back ${side.team} over ${side.opponent}. Market gives ${chance(side.price)}${points > 0 ? `. Your points: ${points}` : ""}${crowd > 0 ? `. Crowd: ${crowd.toFixed(0)}%` : ""}`}
      className={`group relative flex flex-col gap-3 rounded-xl border p-3 text-left transition sm:flex-row sm:items-center ${
        align === "right" ? "items-end text-right sm:flex-row-reverse" : "items-start"
      } ${active ? "" : "border-line/70 hover:border-mute/50 hover:bg-raised/40"}`}
      style={active ? { borderColor: tint, background: `${tint}14` } : undefined}
    >
      <TeamBadge logo={side.teamLogo} abbr={side.teamAbbr} color={side.teamColor} size="lg" />
      <div className={`min-w-0 ${align === "right" ? "sm:text-right" : ""}`}>
        <div className="truncate font-display text-2xl font-black uppercase leading-none sm:text-[28px]">{side.team}</div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums text-mute" style={{ justifyContent: align === "right" ? "flex-end" : undefined }}>
          {side.teamRecord ? <span>{side.teamRecord}</span> : null}
          <span className="text-ice">{chance(side.price)}</span>
          <span>pays {multiplier(side.price)}</span>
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

function CrowdSplit({ home, away, crowd }: { home: ProposalView; away: ProposalView; crowd: Map<number, number> }) {
  const a = crowd.get(home.index) ?? 0;
  const b = crowd.get(away.index) ?? 0;
  const total = a + b;
  return (
    <div className="mt-4">
      <div className="mb-1.5 flex items-center justify-between text-xs tabular-nums">
        <span className={a > b ? "font-semibold text-flare" : "text-mute"}>{a.toFixed(0)}%</span>
        <span className="text-mute/70">{total > 0 ? "crowd" : "no picks yet"}</span>
        <span className={b > a ? "font-semibold text-flare" : "text-mute"}>{b.toFixed(0)}%</span>
      </div>
      <div className="flex h-1 overflow-hidden rounded-full bg-raised">
        <div className="h-full bg-flare transition-[width] duration-500" style={{ width: `${Math.min(50, a / 2)}%`, marginLeft: `${50 - Math.min(50, a / 2)}%` }} />
        <div className="h-full w-px bg-mute/50" />
        <div className="h-full bg-flare transition-[width] duration-500" style={{ width: `${Math.min(50, b / 2)}%` }} />
      </div>
    </div>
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
