"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CONVICTION_FLOOR, MAX_FILLED_LINES, RANDOM_SAMPLES, ROOM_OPENS_AT_PICKERS, groupGames, type RoundView } from "@dao-bet/shared";
import { americanOdds, compactMoney, money, openPotUsd } from "../lib/format";
import { LineChart } from "./LineChart";
import { BRAND } from "../lib/brand";
import { Scoreboard } from "./Countdown";
import { LockMark } from "./LockMark";
import { CountIn, Reveal, useInView } from "./Motion";
import { PointsRing } from "./PointsRing";
import { TeamBadge } from "./TeamBadge";

const ESPN = "https://a.espncdn.com/i/teamlogos";

/** Stand-ins for the explainer visuals, so they read the same on a quiet night. */
const EXAMPLE = [
  { team: "Knicks", abbr: "NYK", color: "#F58426", logo: `${ESPN}/nba/500-dark/ny.png` },
  { team: "Chiefs", abbr: "KC", color: "#E31837", logo: `${ESPN}/nfl/500-dark/kc.png` },
  { team: "Dodgers", abbr: "LAD", color: "#1E6FD9", logo: `${ESPN}/mlb/500-dark/lad.png` },
  { team: "Arsenal", abbr: "ARS", color: "#EF0107", logo: `${ESPN}/soccer/500/359.png` },
];

const MOVES = [
  {
    title: `Hold ${BRAND.ticker}`,
    body: "Your tokens are your vote and your share. Every holder gets paid when the room wins, whether they picked that day or not.",
    Visual: CoinVisual,
  },
  {
    title: "Make your picks",
    body: "Split 100 points across tonight's games. Go all in on the one you're sure of, or spread them out. Saving your picks is free.",
    Visual: RingVisual,
  },
  {
    title: "Top picks get bet",
    body: `When picks lock, the room's top ${MAX_FILLED_LINES} teams get bet on Polymarket just before each game starts, as long as each has at least ${CONVICTION_FLOOR}% of the points. Everything else sits out.`,
    Visual: LockVisual,
  },
  {
    title: "Collect on wins",
    body: "Wins pay out in USDC. 90% goes to every holder, based on how much they hold. The other 10% goes into the next day's bet.",
    Visual: CollectVisual,
  },
];

/** The four moves of a night, told as you scroll. */
export function Story() {
  const [active, setActive] = useState(0);
  const steps = useRef<(HTMLLIElement | null)[]>([]);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(Number((entry.target as HTMLElement).dataset.step));
        }
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    for (const step of steps.current) if (step) observer.observe(step);
    return () => observer.disconnect();
  }, []);

  return (
    <section className="grid grid-cols-1 gap-10 py-20 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16 lg:py-28">
      <div className="lg:sticky lg:top-28 lg:h-fit">
        <Reveal>
          <p className="eyebrow">How a night works</p>
          <h2 className="mt-3 font-display text-6xl font-black uppercase leading-[0.85] sm:text-7xl">
            Four moves.
            <br />
            <span className="text-mute">One ticket.</span>
          </h2>
        </Reveal>
        <div className="mt-10 hidden items-end gap-6 lg:flex">
          <div className="relative h-40 w-1 overflow-hidden rounded-full bg-line">
            <div className="absolute inset-x-0 top-0 rounded-full bg-volt transition-[height] duration-700 ease-out" style={{ height: `${((active + 1) / MOVES.length) * 100}%` }} />
          </div>
          <div>
            <p className="numeral text-[9rem] leading-[0.75] text-volt">
              <span key={active} className="inline-block animate-rise">
                {String(active + 1).padStart(2, "0")}
              </span>
            </p>
            <p className="mt-3 font-display text-2xl font-black uppercase text-mute">
              <span key={active} className="inline-block animate-rise">
                {MOVES[active].title}
              </span>
            </p>
          </div>
        </div>
      </div>

      <ol className="space-y-6 lg:space-y-16 lg:py-4">
        {MOVES.map(({ title, body, Visual }, index) => (
          <li
            key={title}
            data-step={index}
            ref={(node) => {
              steps.current[index] = node;
            }}
          >
            <Reveal>
              <div className={`panel overflow-hidden transition-colors duration-500 ${active === index ? "border-mute/40" : ""}`}>
                <div className="grid min-h-[17rem] place-items-center border-b border-line/70 bg-night/40 px-6 py-8">
                  <Visual active={active === index} />
                </div>
                <div className="p-6">
                  <p className="numeral text-base text-volt lg:hidden">{String(index + 1).padStart(2, "0")}</p>
                  <h3 className="font-display text-4xl font-black uppercase leading-none">{title}</h3>
                  <p className="mt-3 max-w-lg leading-relaxed text-mute">{body}</p>
                </div>
              </div>
            </Reveal>
          </li>
        ))}
      </ol>
    </section>
  );
}

function CoinVisual() {
  return (
    <div className="flex flex-col items-center gap-5 [perspective:900px]">
      <div className="coin relative h-36 w-36">
        <div className="absolute inset-0 grid place-items-center rounded-full bg-[radial-gradient(circle_at_30%_25%,#e9ff9a,rgb(var(--volt))_45%,#7fa317)] shadow-[inset_0_-10px_24px_rgb(0_0_0/0.35),0_30px_60px_-20px_rgb(var(--volt)/0.5)] [backface-visibility:hidden]">
          <div className="grid h-[78%] w-[78%] place-items-center rounded-full border-2 border-night/25">
            <LockMark className="h-14 w-14 text-night [--mark-cut:rgb(var(--volt))]" />
          </div>
        </div>
        <div className="absolute inset-0 grid place-items-center rounded-full bg-[radial-gradient(circle_at_70%_25%,#e9ff9a,rgb(var(--volt))_45%,#7fa317)] [backface-visibility:hidden] [transform:rotateY(180deg)]">
          <span className="font-display text-3xl font-black text-night">{BRAND.ticker}</span>
        </div>
      </div>
      <div className="h-3 w-28 rounded-[50%] bg-black/60 blur-md" />
    </div>
  );
}

const SPLITS = [
  [55, 25, 20, 0],
  [30, 30, 25, 15],
  [100, 0, 0, 0],
  [40, 0, 35, 25],
];

function RingVisual({ active }: { active: boolean }) {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setTurn((value) => (value + 1) % SPLITS.length), 2200);
    return () => window.clearInterval(id);
  }, [active]);
  const split = SPLITS[turn];
  return (
    <div className="flex w-full max-w-sm items-center gap-6">
      <PointsRing size={150} slices={EXAMPLE.map((team, index) => ({ key: team.abbr, value: split[index], color: team.color, label: team.team }))}>
        <div>
          <p className="numeral text-4xl leading-none text-volt">100</p>
          <p className="text-[11px] text-mute">points</p>
        </div>
      </PointsRing>
      <ul className="flex-1 space-y-2.5">
        {EXAMPLE.map((team, index) => (
          <li key={team.abbr} className={`flex items-center gap-2.5 transition-opacity duration-500 ${split[index] === 0 ? "opacity-30" : ""}`}>
            <TeamBadge logo={team.logo} abbr={team.abbr} color={team.color} size="sm" />
            <span className="flex-1 font-display text-lg font-black uppercase">{team.team}</span>
            <span className="numeral w-9 text-right text-xl">{split[index]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const LINES = [
  { ...EXAMPLE[0], crowd: 48, locked: true },
  { ...EXAMPLE[2], crowd: 31, locked: true },
  { ...EXAMPLE[1], crowd: 21, locked: true },
  { ...EXAMPLE[3], crowd: 9, locked: false },
];

function LockVisual({ active }: { active: boolean }) {
  const { ref, shown } = useInView<HTMLUListElement>({ threshold: 0.5 });
  const on = shown || active;
  return (
    <ul ref={ref} className="w-full max-w-sm space-y-2.5">
      {LINES.map((line, index) => (
        <li key={line.abbr} className={`relative flex items-center gap-3 rounded-xl border px-3 py-2.5 ${line.locked ? "border-line bg-surface" : "border-line/50 text-mute"}`}>
          <TeamBadge logo={line.logo} abbr={line.abbr} color={line.color} size="sm" />
          <span className={`flex-1 font-display text-lg font-black uppercase ${line.locked ? "" : "line-through decoration-loss/70"}`}>{line.team}</span>
          {line.locked ? (
            <span
              className={`rounded-md border-2 border-volt px-1.5 py-0.5 font-display text-xs font-black uppercase tracking-widest text-volt ${on ? "animate-stamp" : "opacity-0"}`}
              style={{ animationDelay: `${300 + index * 350}ms` }}
            >
              Locked
            </span>
          ) : (
            <span className="text-[11px]">under {CONVICTION_FLOOR}%</span>
          )}
          <span className={`numeral w-12 text-right text-xl ${line.locked ? "text-flare" : ""}`}>{line.crowd}%</span>
        </li>
      ))}
    </ul>
  );
}

const DAYS = [38, 0, 64, 22, 0, 81, 47];

function CollectVisual({ active }: { active: boolean }) {
  const { ref, shown } = useInView<HTMLDivElement>({ threshold: 0.5 });
  const on = shown || active;
  return (
    <div ref={ref} className="w-full max-w-sm">
      <div className="flex items-end justify-between">
        <div>
          <p className="text-xs text-mute">An example week, to holders</p>
          <p className="numeral text-5xl leading-none text-volt">{on ? <CountIn value={252} format={(n) => `+$${Math.round(n)}`} /> : "+$0"}</p>
        </div>
        <span className="chip border-volt/40 text-volt">USDC</span>
      </div>
      <div className="mt-5 flex h-24 items-end gap-2">
        {DAYS.map((value, index) => (
          <div key={index} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
            <div
              className={`w-full rounded-t-md transition-[height] duration-1000 ease-out ${value > 0 ? "bg-volt" : "bg-line"}`}
              style={{ height: on ? `${Math.max(4, value)}%` : "4%", transitionDelay: `${index * 90}ms` }}
            />
            <span className="text-[10px] text-mute">{"MTWTFSS"[index]}</span>
          </div>
        ))}
      </div>
      <div className="mt-5 flex h-2 overflow-hidden rounded-full bg-raised">
        <div className="h-full bg-volt transition-[width] duration-1000 ease-out" style={{ width: on ? "90%" : "0%" }} />
        <div className="h-full bg-ice transition-[width] delay-500 duration-700 ease-out" style={{ width: on ? "10%" : "0%" }} />
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-mute">
        <span>90% to holders</span>
        <span className="text-ice">10% to the next bet</span>
      </div>
    </div>
  );
}

const NUMBERS = [
  { value: 100, suffix: "", label: "points per holder, every night" },
  { value: CONVICTION_FLOOR, suffix: "%", label: "of the room's points needed to bet a team" },
  { value: MAX_FILLED_LINES, suffix: "", label: "bets a day at most, so the pot stays focused" },
  { value: RANDOM_SAMPLES + 2, suffix: "", label: "balance checks a day, most at random times, so nobody can game it" },
];

/** The rules that keep it fair, counting up as they arrive. */
export function Numbers() {
  return (
    <section className="py-20">
      <Reveal>
        <h2 className="max-w-2xl font-display text-5xl font-black uppercase leading-[0.9] sm:text-6xl">
          Rules <span className="text-volt">nobody can bend.</span>
        </h2>
        <p className="mt-4 max-w-xl text-mute">Each one is enforced on-chain or published so anyone can check it.</p>
      </Reveal>
      <div className="mt-12 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-4">
        {NUMBERS.map((number, index) => (
          <Reveal key={number.label} delay={index * 90} className="bg-surface px-6 py-8">
            <p className="numeral text-6xl leading-none sm:text-7xl">
              <CountIn value={number.value} />
              {number.suffix}
            </p>
            <p className="mt-3 text-sm leading-snug text-mute">{number.label}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/** The last word: tonight's clock and the way in. */
export function FinalCall({ round }: { round: RoundView | null }) {
  return (
    <section className="relative isolate my-16 overflow-hidden rounded-3xl border border-line bg-surface px-6 py-20 text-center sm:py-28">
      <div className="floodlights -z-10 opacity-80" />
      <div className="aurora -z-10 left-1/2 top-1/2 h-[28rem] w-[28rem] -translate-x-1/2 -translate-y-1/2" />
      <Reveal>
        <p className="eyebrow">Tonight locks in</p>
        <div className="mt-5 flex justify-center">
          <Scoreboard endTs={round?.endTs ?? null} />
        </div>
        <h2 className="mx-auto mt-10 max-w-3xl font-display text-6xl font-black uppercase leading-[0.85] sm:text-8xl">
          Make the call <span className="text-volt">before it locks.</span>
        </h2>
        <Link href="/board" className="btn-volt sheen mt-10 px-8 py-4 text-xl">
          Make tonight&apos;s picks
        </Link>
      </Reveal>
    </section>
  );
}

/**
 * Tonight in numbers, straight from the live slate: real money on real games.
 * Everything here is today's data, so the page proves it's live before it explains anything.
 */
export function LiveStrip({ round }: { round: RoundView | null }) {
  if (!round || round.proposals.length === 0) return null;
  const games = groupGames(round.proposals);
  const traded = games.reduce((sum, game) => sum + game.volume, 0);
  const sports = new Set(games.map((game) => game.sport)).size;
  const pot = openPotUsd(round);
  const stats: { label: string; value: number; format: (n: number) => string }[] = [
    { label: "bet on tonight's games on Polymarket today", value: traded, format: (n) => compactMoney(n) },
    { label: games.length === 1 ? "game on the slate" : "games on the slate", value: games.length, format: (n) => String(Math.round(n)) },
    { label: sports === 1 ? "sport" : "sports", value: sports, format: (n) => String(Math.round(n)) },
    { label: "on the line tonight", value: pot, format: (n) => money(n, { cents: false }) },
  ];
  return (
    <Reveal className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line md:grid-cols-4">
      {stats.map((stat, index) => (
        <div key={stat.label} className="relative bg-surface/80 px-5 py-5">
          {index === 0 ? (
            <span className="absolute right-4 top-4 flex items-center gap-1.5 text-[11px] font-medium text-ice">
              <span className="h-1.5 w-1.5 animate-blink rounded-full bg-ice" /> Live
            </span>
          ) : null}
          <p className="numeral text-4xl leading-none sm:text-5xl">
            <CountIn value={stat.value} format={stat.format} />
          </p>
          <p className="mt-2 text-xs text-mute">{stat.label}</p>
        </div>
      ))}
    </Reveal>
  );
}

/**
 * The idea in one picture, with tonight's busiest game: the market's line,
 * how it has moved, and the room's lean beside it.
 */
export function EdgeSection({ round }: { round: RoundView | null }) {
  const game = round ? groupGames(round.proposals).sort((a, b) => b.volume - a.volume)[0] : undefined;
  if (!round || !game) return null;
  const [home, away] = game.sides;
  const favorite = home.price >= away.price ? home : away;
  return (
    <section className="grid grid-cols-1 items-center gap-10 py-20 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
      <Reveal>
        <p className="eyebrow">Where the edge lives</p>
        <h2 className="mt-3 text-balance font-display text-[2.6rem] font-black uppercase leading-[0.9] sm:text-6xl lg:text-5xl">
          <span className="block">Market prices it.</span>
          <span className="block text-volt">Room finds the miss.</span>
        </h2>
        <p className="mt-5 max-w-md leading-relaxed text-mute">
          The odds come straight from Polymarket, and your picks don&apos;t move them. Betting the favorite only gets you a fair price. The room
          wins when it spots what the market missed: a team written off too fast, or an underdog with a real shot.
        </p>
        <ul className="mt-6 space-y-2 text-sm">
          <li className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-ice" /> <span className="text-ink">Market</span> <span className="text-mute">each team&apos;s chance on Polymarket</span>
          </li>
          <li className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-flare" /> <span className="text-ink">Room</span> <span className="text-mute">where holders put their points</span>
          </li>
        </ul>
      </Reveal>
      <Reveal delay={120}>
        <div className="panel p-5">
          <div className="flex items-center justify-between text-xs text-mute">
            <span>
              Tonight&apos;s busiest game · <span className="text-ink/80">{game.leagueName}</span>
            </span>
            <span className="tabular-nums">{compactMoney(game.volume)} traded</span>
          </div>
          <div className="mt-4 flex items-center justify-between gap-3">
            {[home, away].map((side, position) => (
              <div key={side.index} className={`flex min-w-0 flex-1 items-center gap-3 ${position === 1 ? "flex-row-reverse text-right" : ""}`}>
                <TeamBadge logo={side.teamLogo} abbr={side.teamAbbr} color={side.teamColor} size="md" />
                <div className="min-w-0">
                  <p className="truncate font-display text-2xl font-black uppercase leading-none">
                    <span className="sm:hidden">{side.teamAbbr}</span>
                    <span className="hidden sm:inline">{side.team}</span>
                  </p>
                  <p className="mt-1 text-xs tabular-nums text-ice">
                    {Math.round(side.price * 100)}% · {americanOdds(side.price)}
                  </p>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-5 space-y-2">
            <LeanBar label="Market" left={home.price / (home.price + away.price || 1)} tone="ice" />
            {round.roomShown ? (
              <>
                <LeanBar label="Room" left={home.crowd + away.crowd > 0 ? home.crowd / (home.crowd + away.crowd) : null} tone="flare" />
                {home.crowd + away.crowd === 0 ? <p className="text-center text-[11px] text-mute">No picks on this game yet.</p> : null}
              </>
            ) : (
              <p className="text-center text-[11px] text-mute">The room&apos;s lean opens once {ROOM_OPENS_AT_PICKERS} people have picked.</p>
            )}
          </div>
          <div className="mt-4 rounded-xl border border-line/70 bg-night/40 p-3">
            <LineChart roundId={round.roundId} game={game.game} lockTs={round.endTs} focus={favorite.index} initialRange="1W" />
          </div>
          <Link href="/board" className="mt-4 flex items-center justify-between text-sm font-medium text-mute hover:text-ink">
            Every game&apos;s line is on the board
            <span aria-hidden>→</span>
          </Link>
        </div>
      </Reveal>
    </section>
  );
}

/** One lean, home share on the left, away on the right, as the board draws it. */
function LeanBar({ label, left, tone }: { label: string; left: number | null; tone: "ice" | "flare" }) {
  const fill = tone === "ice" ? "bg-ice" : "bg-flare";
  const pct = left === null ? null : Math.round(left * 100);
  return (
    <div className="grid grid-cols-[2.5rem_1fr_3.5rem_1fr_2.5rem] items-center gap-2 text-xs tabular-nums">
      <span className="text-mute">{pct === null ? "—" : `${pct}%`}</span>
      <div className="flex h-1.5 justify-end overflow-hidden rounded-l-full bg-raised">
        <div className={`h-full ${fill}`} style={{ width: `${pct ?? 0}%` }} />
      </div>
      <span className="text-center text-[11px] text-mute">{label}</span>
      <div className="flex h-1.5 overflow-hidden rounded-r-full bg-raised">
        <div className={`h-full ${fill}`} style={{ width: `${pct === null ? 0 : 100 - pct}%` }} />
      </div>
      <span className="text-right text-mute">{pct === null ? "—" : `${100 - pct}%`}</span>
    </div>
  );
}
