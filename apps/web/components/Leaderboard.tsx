"use client";

import Link from "next/link";
import type { LeaderRow } from "@dao-bet/shared";
import { signed } from "../lib/format";
import { Icon } from "./Icon";

const MEDALS = ["text-gold", "text-ink/80", "text-[#e0905a]"];

export function Leaderboard({ rows, you }: { rows: LeaderRow[]; you: LeaderRow | null }) {
  const showYou = you && !rows.some((row) => row.isYou);
  return (
    <div className="panel overflow-hidden">
      <div className="flex items-center justify-between border-b border-line/70 px-5 py-4">
        <div>
          <p className="eyebrow flex items-center gap-1.5 text-gold">
            <Icon name="trophy" className="h-3.5 w-3.5" /> Top pickers
          </p>
          <p className="mt-1 text-xs text-mute">Scored at the odds when picks lock</p>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-mute">
          Nobody&apos;s been graded yet. Picks score once their games finish.{" "}
          <Link href="/board" className="text-volt underline underline-offset-4">
            Get on the board
          </Link>
          .
        </p>
      ) : (
        <ol>
          {rows.map((row) => (
            <Row key={`${row.rank}-${row.name}`} row={row} />
          ))}
          {showYou && you ? (
            <>
              <li className="px-5 py-1 text-center text-xs tabular-nums text-mute">···</li>
              <Row row={you} />
            </>
          ) : null}
        </ol>
      )}
    </div>
  );
}

function Row({ row }: { row: LeaderRow }) {
  return (
    <li className={`flex items-center gap-3 border-b border-line/40 px-5 py-3 last:border-0 ${row.isYou ? "bg-volt/10" : ""}`}>
      <span className={`numeral w-7 text-2xl ${MEDALS[row.rank - 1] ?? "text-mute"}`}>{row.rank}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">
          {row.name}
          {row.isYou ? <span className="ml-2 rounded-full bg-volt px-1.5 py-0.5 text-[11px] font-medium text-night">You</span> : null}
        </p>
        <p className="text-xs tabular-nums text-mute">
          {row.hits}/{row.picks} hit · {row.rounds} {row.rounds === 1 ? "day" : "days"}
        </p>
      </div>
      <span className={`numeral text-2xl ${row.score > 0 ? "text-volt" : row.score < 0 ? "text-loss" : "text-mute"}`}>{signed(row.score)}</span>
    </li>
  );
}
