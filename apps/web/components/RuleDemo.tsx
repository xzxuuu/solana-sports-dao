"use client";

import { useState } from "react";
import { CONVICTION_FLOOR, MAX_FILLED_LINES, buildBook } from "@dao-bet/shared";
import { TeamBadge } from "./TeamBadge";

const ESPN = "https://a.espncdn.com/i/teamlogos";

const TEAMS = [
  { name: "Buccaneers", abbr: "TB", color: "#D50A0A", start: 40, logo: `${ESPN}/nfl/500-dark/tb.png` },
  { name: "Eagles", abbr: "PHI", color: "#0B8A8F", start: 30, logo: `${ESPN}/nfl/500-dark/phi.png` },
  { name: "Guardians", abbr: "CLE", color: "#E31937", start: 20, logo: `${ESPN}/mlb/500-dark/cle.png` },
  { name: "Dodgers", abbr: "LAD", color: "#1E6FD9", start: 10, logo: `${ESPN}/mlb/500-dark/lad.png` },
  { name: "Chiefs", abbr: "KC", color: "#E31837", start: 0, logo: `${ESPN}/nfl/500-dark/kc.png` },
];

/** Drag the crowd's numbers and watch the real `buildBook` rule redraw the ticket. */
export function RuleDemo() {
  const [crowd, setCrowd] = useState(TEAMS.map((team) => team.start));
  const book = buildBook(crowd.map((value, index) => ({ index, game: index, crowd: value })));
  const kept = new Map(book.map((line) => [line.index, line]));
  const rank = [...crowd.keys()].filter((index) => crowd[index] >= CONVICTION_FLOOR).sort((a, b) => crowd[b] - crowd[a] || a - b);

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="panel p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <p className="eyebrow">Where the room&apos;s points are</p>
          <button type="button" onClick={() => setCrowd(TEAMS.map((team) => team.start))} className="text-xs font-medium text-mute hover:text-volt">
            Reset
          </button>
        </div>
        <ul className="space-y-4">
          {TEAMS.map((team, index) => (
            <li key={team.name} className="flex items-center gap-3">
              <TeamBadge logo={team.logo} abbr={team.abbr} color={team.color} size="sm" />
              <div className="flex-1">
                <div className="mb-1 flex items-baseline justify-between">
                  <span className="font-display text-xl font-black uppercase">{team.name}</span>
                  <span className={`numeral text-2xl ${crowd[index] < CONVICTION_FLOOR ? "text-mute" : "text-flare"}`}>{crowd[index]}%</span>
                </div>
                <div className="relative">
                <span
                  className="pointer-events-none absolute -top-1 bottom-[-4px] z-10 border-l-2 border-dashed border-volt/70"
                  style={{ left: `${(CONVICTION_FLOOR / 60) * 100}%` }}
                  aria-hidden
                />
                <input
                  type="range"
                  min={0}
                  max={60}
                  step={5}
                  value={crowd[index]}
                  aria-label={`${team.name}: share of the room's points`}
                  onChange={(event) => {
                    const next = [...crowd];
                    next[index] = Number(event.target.value);
                    setCrowd(next);
                  }}
                  className="h-2 w-full cursor-pointer appearance-none rounded-full bg-night accent-[rgb(var(--flare))]"
                  style={{ background: `linear-gradient(90deg, rgb(var(--flare)) ${(crowd[index] / 60) * 100}%, rgb(var(--raised)) 0)` }}
                />
                </div>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-sm text-mute">
          The dashed line is the {CONVICTION_FLOOR}% cutoff. Drag a team past it and watch what gets bet.
        </p>
      </div>

      <div className="panel relative overflow-hidden p-5 sm:p-6">
        <div className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-volt/10 blur-3xl" />
        <p className="eyebrow text-volt">What gets bet</p>
        <ul className="relative mt-4 space-y-3">
          {TEAMS.map((team, index) => {
            const line = kept.get(index);
            const reason =
              crowd[index] === 0
                ? "Nobody's on it"
                : crowd[index] < CONVICTION_FLOOR
                  ? `Under ${CONVICTION_FLOOR}% · skipped`
                  : rank.indexOf(index) >= MAX_FILLED_LINES
                    ? `Top ${MAX_FILLED_LINES} only · skipped`
                    : "";
            return (
              <li key={team.name} className={`rounded-2xl border p-3 transition ${line ? "border-volt/40 bg-volt/5" : "border-line/60 text-mute"}`}>
                <div className="flex items-center justify-between gap-3">
                  <span className={`font-display text-xl font-black uppercase ${line ? "" : "line-through decoration-loss/70"}`}>{team.name}</span>
                  {line ? (
                    <span className="numeral text-3xl text-volt">{Math.round(line.stakeShare * 100)}%</span>
                  ) : (
                    <span className="text-xs font-medium text-mute">{reason}</span>
                  )}
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-night">
                  <div className="h-full rounded-full bg-volt transition-[width] duration-500" style={{ width: `${(line?.stakeShare ?? 0) * 100}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="relative mt-4 text-sm text-mute">
          {book.length === 0
            ? "No team reaches the cutoff, so nothing gets bet. The pot rolls to tomorrow."
            : book.length === 1
              ? "The whole pot goes on one team."
              : `The pot is split across ${book.length} bets, more on the teams the room is surest of.`}
        </p>
      </div>
    </div>
  );
}
