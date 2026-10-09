"use client";

import Link from "next/link";
import type { MyPick, MyRound } from "@dao-bet/shared";
import { kickoff, multiplier, shortDate, signed } from "../lib/format";
import { useCountdown } from "./Countdown";
import { Icon } from "./Icon";
import { TeamBadge } from "./TeamBadge";

/**
 * Your recent cards, with each pick's game state. Today's card is listed once
 * you've signed a read; until then it's shown only as private, with no hint
 * about whether you filed one.
 */
export function MyPicks({ rounds, openHidden = false }: { rounds: MyRound[]; openHidden?: boolean }) {
  if (rounds.length === 0 && !openHidden) {
    return (
      <section className="panel flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <p className="font-display text-2xl font-black uppercase leading-none">No picks yet</p>
          <p className="mt-1 text-sm text-mute">Make today&apos;s picks and they show up here, then get scored as the games finish.</p>
        </div>
        <Link href="/board" className="btn-volt">
          Make picks <Icon name="arrow" className="h-4 w-4" />
        </Link>
      </section>
    );
  }
  return (
    <section className="space-y-4">
      {openHidden ? <PrivateDay /> : null}
      {rounds.map((round) => (
        <CardRow key={round.roundId} round={round} />
      ))}
    </section>
  );
}

function PrivateDay() {
  return (
    <section className="panel flex flex-wrap items-center justify-between gap-4 p-5">
      <div>
        <p className="font-display text-2xl font-black uppercase leading-none">Today&apos;s card is private</p>
        <p className="mt-1 text-sm text-mute">It shows here once the day locks. Sign with your wallet to see yours now.</p>
      </div>
      <Link href="/board" className="btn-volt">
        Make picks <Icon name="arrow" className="h-4 w-4" />
      </Link>
    </section>
  );
}

function CardRow({ round }: { round: MyRound }) {
  const open = round.status === "open";
  return (
    <article className={`panel overflow-hidden ${open ? "border-volt/40" : ""}`}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line/60 px-5 py-4">
        <div>
          <p className="eyebrow">{open ? "Your card today" : "Your card"}</p>
          <p className="font-display text-xl font-black uppercase leading-none">
            <span className="text-mute">#{round.roundId}</span> · {shortDate(round.endTs)}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {round.score !== null ? <span className={`numeral text-2xl ${round.score >= 0 ? "text-volt" : "text-loss"}`}>{signed(round.score)}</span> : null}
          {open ? <LocksIn endTs={round.endTs} /> : <StatusChip round={round} />}
        </div>
      </header>
      {round.picks === null ? (
        <p className="px-5 py-4 text-sm text-mute">Your picks stay private until the day locks. Sign with your wallet to see them.</p>
      ) : (
        <ul className="divide-y divide-line/40">
          {round.picks.map((pick) => (
            <PickRow key={pick.index} pick={pick} />
          ))}
        </ul>
      )}
      {open ? (
        <Link href="/board" className="flex items-center justify-between border-t border-line/60 px-5 py-3 text-sm font-medium text-mute hover:text-ink">
          Change your picks until it locks
          <Icon name="arrow" className="h-4 w-4" />
        </Link>
      ) : null}
    </article>
  );
}

function PickRow({ pick }: { pick: MyPick }) {
  return (
    <li className="flex items-center gap-3 px-5 py-3">
      <span className="numeral w-9 text-right text-2xl">{pick.percent}</span>
      <TeamBadge logo={pick.teamLogo} abbr={pick.teamAbbr} color={pick.teamColor} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-display text-lg font-black uppercase leading-none">
          {pick.team} <span className="font-sans text-xs font-medium normal-case text-mute">over {pick.opponent}</span>
        </p>
        <p className="mt-1 text-xs tabular-nums text-mute">
          {Math.round(pick.price * 100)}% to win · pays {multiplier(pick.price)}
        </p>
      </div>
      <GameState pick={pick} />
    </li>
  );
}

function GameState({ pick }: { pick: MyPick }) {
  if (pick.result === "won") return <span className="rounded-md border border-volt/60 px-2 py-0.5 font-display text-sm font-black uppercase text-volt">Won</span>;
  if (pick.result === "lost") return <span className="rounded-md border border-loss/60 px-2 py-0.5 font-display text-sm font-black uppercase text-loss">Lost</span>;
  if (pick.result === "void") return <span className="rounded-md border border-line px-2 py-0.5 font-display text-sm font-black uppercase text-mute">Push</span>;
  if (new Date(pick.gameStart).getTime() <= Date.now()) {
    return (
      <span className="flex items-center gap-1.5 text-xs font-medium text-ice">
        <span className="h-1.5 w-1.5 animate-blink rounded-full bg-ice" /> Live
      </span>
    );
  }
  return <span className="text-right text-xs tabular-nums text-mute">{kickoff(pick.gameStart)}</span>;
}

function LocksIn({ endTs }: { endTs: string }) {
  const { ms, parts } = useCountdown(endTs);
  return <span className="chip border-volt/50 text-volt">{ms > 0 ? `Locks in ${parts.join(":")}` : "Locking"}</span>;
}

function StatusChip({ round }: { round: MyRound }) {
  const done = (round.picks ?? []).every((pick) => pick.result !== null);
  if (round.status === "cancelled") return <span className="chip">No bet that day</span>;
  return done ? <span className="chip">Final</span> : <span className="chip border-ice/50 text-ice">Locked · games in progress</span>;
}
