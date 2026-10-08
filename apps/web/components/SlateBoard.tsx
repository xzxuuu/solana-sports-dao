"use client";

import Link from "next/link";
import { buildBook, groupGames, type RoundView } from "@dao-bet/shared";
import { americanOdds, kickoff, money, openPotUsd } from "../lib/format";
import { useCountdown } from "./Countdown";
import { TeamBadge } from "./TeamBadge";

/** Tonight's games as a scoreboard: each side's share of the crowd, with today's locks lit. */
export function SlateBoard({ round }: { round: RoundView }) {
  const games = groupGames(round.proposals)
    .sort((a, b) => b.volume - a.volume)
    .slice(0, 6);
  const locks = new Set(buildBook(round.proposals).map((line) => line.index));
  const { ms, parts } = useCountdown(round.endTs);
  const pot = openPotUsd(round);

  return (
    <Link href="/board" className="group block overflow-hidden rounded-2xl border border-line bg-surface/90 transition hover:border-mute/50">
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <span className="text-xs font-medium text-mute">Tonight</span>
        <span className="text-xs font-medium text-mute">
          {ms > 0 ? (
            <>
              Locks in <span className="text-ink">{parts.join(":")}</span>
            </>
          ) : (
            "Locking"
          )}
        </span>
      </div>
      <ul>
        {games.map((game) => {
          const [home, away] = game.sides;
          const total = home.crowd + away.crowd;
          return (
            <li key={game.game} className="grid grid-cols-[1fr_4.5rem_1fr] items-center gap-3 border-b border-line/60 px-5 py-3.5 last:border-0 sm:grid-cols-[1fr_5.5rem_1fr]">
              <Side side={home} rival={away} lit={locks.has(home.index)} />
              <div className="text-center">
                <div className="flex h-1 overflow-hidden rounded-full bg-raised">
                  <div className="h-full bg-ink/80 transition-[width] duration-700" style={{ width: total > 0 ? `${(home.crowd / total) * 100}%` : "50%", opacity: total > 0 ? 1 : 0.25 }} />
                </div>
                <p className="mt-1.5 text-xs tabular-nums text-mute">{total > 0 ? "room" : kickoff(game.gameStart).replace(/^(Today|Tomorrow) /, "")}</p>
              </div>
              <Side side={away} rival={home} lit={locks.has(away.index)} align="right" />
            </li>
          );
        })}
      </ul>
      <div className="flex items-center justify-between bg-raised/50 px-5 py-4">
        <span className="text-xs font-medium text-mute">
          {round.voters} {round.voters === 1 ? "picker" : "pickers"} · {pot > 0 ? money(pot, { cents: false }) : "—"} on the line
        </span>
        <span className="font-display text-lg font-black uppercase text-volt transition group-hover:translate-x-1">Pick →</span>
      </div>
    </Link>
  );
}

type Proposal = RoundView["proposals"][number];

function Side({ side, rival, lit, align = "left" }: { side: Proposal; rival: Proposal; lit: boolean; align?: "left" | "right" }) {
  const role = side.price > rival.price ? "Fav" : side.price < rival.price ? "Dog" : "Even";
  return (
    <div className={`flex min-w-0 items-center gap-3 ${align === "right" ? "flex-row-reverse text-right" : ""}`}>
      <TeamBadge logo={side.teamLogo} abbr={side.teamAbbr} color={side.teamColor} size="sm" />
      <div className="min-w-0">
        <p className={`truncate font-display text-xl font-black uppercase leading-none ${lit ? "text-volt" : ""}`}>
          <span className="sm:hidden">{side.teamAbbr}</span>
          <span className="hidden sm:inline">{side.team}</span>
        </p>
        <p className={`mt-1 text-xs tabular-nums ${role === "Fav" ? "text-ice" : role === "Dog" ? "text-gold" : "text-mute"}`}>
          {role} {americanOdds(side.price)}
        </p>
      </div>
    </div>
  );
}
