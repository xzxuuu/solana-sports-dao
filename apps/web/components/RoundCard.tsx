"use client";

import { useState } from "react";
import { groupGames, type RoundView } from "@dao-bet/shared";
import { chance, kickoff, money, shortDate, usdc } from "../lib/format";
import { CardList } from "./CardList";
import { Icon } from "./Icon";
import { TeamBadge } from "./TeamBadge";
import { Ticket } from "./Ticket";

const STATUS = {
  open: { label: "Open", className: "border-volt/50 text-volt" },
  executed: { label: "Games live", className: "border-ice/50 text-ice" },
  settled: { label: "Settled", className: "border-line text-ink" },
  cancelled: { label: "No bet", className: "border-line text-mute" },
};

export function RoundCard({ round }: { round: RoundView }) {
  const [open, setOpen] = useState(false);
  const paid = usdc(round.payoutUsdc);
  const status = STATUS[round.status];
  // Busiest first, the same order as the board.
  const games = groupGames(round.proposals).sort((a, b) => b.volume - a.volume);

  return (
    <article className="panel overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
        <div className="flex items-center gap-3">
          <span className="numeral text-3xl text-mute">#{round.roundId}</span>
          <div>
            <p className="font-display text-xl font-black uppercase leading-none">{shortDate(round.endTs)}</p>
            <p className="text-xs tabular-nums text-mute">
              {round.voters} {round.voters === 1 ? "picker" : "pickers"} · {games.length} games
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {round.status === "settled" ? (
            paid > 0 ? (
              <span className="numeral text-2xl text-volt">+{money(paid, { cents: false })} to holders</span>
            ) : (
              <span className="chip">No win · holders keep their fees</span>
            )
          ) : null}
          <span className={`chip ${status.className}`}>
            {round.status === "executed" ? <span className="h-1.5 w-1.5 animate-blink rounded-full bg-ice" /> : null}
            {status.label}
          </span>
        </div>
      </header>

      <div className="p-5">
        {round.status === "open" ? (
          <Ticket round={round} compact title="The room's bet so far" />
        ) : round.bets.length > 0 ? (
          <Ticket round={round} compact title="The room's bet" />
        ) : (
          <p className="rounded-2xl border border-dashed border-line p-4 text-sm text-mute">
            Nothing cleared the 15% bar, so the pot stayed in the treasury.
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between border-t border-line/60 px-5 py-3 text-xs font-medium text-mute hover:text-ink"
      >
        Every game on the slate
        <Icon name={open ? "minus" : "plus"} className="h-4 w-4" />
      </button>
      {open ? (
        <ul className="divide-y divide-line/40 border-t border-line/40">
          {games.map((game) => (
            <li key={game.game} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-5 py-3">
              {game.sides.map((side, position) => (
                <div key={side.index} className={`flex items-center gap-2 ${position === 1 ? "order-3 flex-row-reverse text-right" : ""}`}>
                  <TeamBadge logo={side.teamLogo} abbr={side.teamAbbr} color={side.teamColor} size="sm" />
                  <div className="min-w-0">
                    <p className={`truncate font-display text-lg font-black uppercase leading-none ${side.result === "won" ? "text-volt" : side.result === "lost" ? "text-mute line-through decoration-loss/60" : ""}`}>
                      {side.team}
                    </p>
                    <p className="text-xs tabular-nums text-mute">
                      {chance(side.price)} to win{round.roomShown ? ` · room ${side.crowd.toFixed(0)}%` : ""}
                    </p>
                  </div>
                </div>
              ))}
              <span className="order-2 text-center text-[11px] font-medium tabular-nums text-mute">
                {game.sides[0].result !== null ? (
                  game.sides.every((side) => side.result === "void") ? "push" : "final"
                ) : new Date(game.gameStart).getTime() <= Date.now() ? (
                  <span className="text-ice">live</span>
                ) : (
                  kickoff(game.gameStart).replace(/^(Today|Tomorrow) /, "")
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <CardList round={round} />
    </article>
  );
}
