"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CONVICTION_FLOOR, MAX_FILLED_LINES, RANDOM_SAMPLES, groupGames, type RoundView } from "@dao-bet/shared";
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

const SLOGANS = ["Only the locks get bet", "100 points a night", `Hold ${BRAND.ticker}, get paid`, "The room picks, the pot plays", "No lock, no bet"];

/** Two crossing bands: tonight's matchups and what the room is about. */
export function Ticker({ round }: { round: RoundView | null }) {
  const games = round ? groupGames(round.proposals).slice(0, 10) : [];
  return (
    <div className="band-wrap relative left-1/2 w-screen -translate-x-1/2 overflow-hidden py-12" aria-hidden>
      <div className="relative z-10 -mx-8 -rotate-2 border-y border-night bg-volt py-3 text-night shadow-[0_20px_40px_-20px_rgb(0_0_0/0.9)]">
        <div className="band" style={{ "--speed": "48s" } as CSSProperties}>
          {[0, 1].map((copy) => (
            <div key={copy} className="flex shrink-0 items-center">
              {[...SLOGANS, ...SLOGANS].map((slogan, index) => (
                <span key={index} className="flex items-center gap-6 px-6 font-display text-2xl font-black uppercase tracking-wide sm:text-3xl">
                  {slogan}
                  <LockMark className="h-5 w-5 [--mark-cut:rgb(var(--volt))]" />
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
      {games.length > 0 ? (
        <div className="-mx-8 -mt-3 rotate-1 border-y border-line bg-surface py-3">
          <div className="band band-reverse" style={{ "--speed": "70s" } as CSSProperties}>
            {[0, 1].map((copy) => (
              <div key={copy} className="flex shrink-0 items-center">
                {[...games, ...games].map((game, index) => {
                  const [home, away] = game.sides;
                  return (
                    <span key={index} className="flex items-center gap-3 px-7">
                      <TeamBadge logo={home.teamLogo} abbr={home.teamAbbr} color={home.teamColor} size="sm" />
                      <span className="font-display text-xl font-black uppercase">{home.teamAbbr}</span>
                      <span className="numeral text-xl text-flare">{Math.round(home.crowd)}</span>
                      <span className="text-xs text-mute">vs</span>
                      <span className="numeral text-xl text-flare">{Math.round(away.crowd)}</span>
                      <span className="font-display text-xl font-black uppercase">{away.teamAbbr}</span>
                      <TeamBadge logo={away.teamLogo} abbr={away.teamAbbr} color={away.teamColor} size="sm" />
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

const MOVES = [
  {
    title: `Hold ${BRAND.ticker}`,
    body: "Your tokens are your seat and your share. Every holder gets paid when the room wins, picks or not.",
    Visual: CoinVisual,
  },
  {
    title: "Call the slate",
    body: "Spread 100 points across tonight's games. Pile them on one lock or hedge across five. Sign it, no gas.",
    Visual: RingVisual,
  },
  {
    title: "The locks get bet",
    body: `At the close, the room's surest calls, up to ${MAX_FILLED_LINES}, clearing ${CONVICTION_FLOOR}%, take the day's pot on Polymarket. Everything else sits out.`,
    Visual: LockVisual,
  },
  {
    title: "Collect on wins",
    body: "Winnings come back as USDC. Ninety percent goes to every holder by weight; the sharpest pickers split the rest.",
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

      <ol className="space-y-6 lg:space-y-[18vh] lg:py-[8vh]">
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
          <span className={`numeral text-xl ${line.locked ? "text-flare" : ""}`}>{line.crowd}%</span>
          {line.locked && on ? (
            <span
              className="absolute -right-2 -top-2 animate-stamp rounded-md border-2 border-volt bg-night px-2 py-0.5 font-display text-sm font-black uppercase tracking-widest text-volt"
              style={{ animationDelay: `${300 + index * 350}ms` }}
            >
              Locked
            </span>
          ) : null}
          {!line.locked ? <span className="text-[11px]">under {CONVICTION_FLOOR}%</span> : null}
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
          <p className="text-xs text-mute">This week, to holders</p>
          <p className="numeral text-5xl leading-none text-volt">{on ? <CountIn value={252} format={(n) => `+$${Math.round(n)}`} /> : "+$0"}</p>
        </div>
        <span className="chip border-volt/40 text-volt">USDC</span>
      </div>
      <div className="mt-5 flex h-24 items-end gap-2">
        {DAYS.map((value, index) => (
          <div key={index} className="flex flex-1 flex-col items-center gap-1.5">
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
        <div className="h-full bg-gold transition-[width] delay-500 duration-700 ease-out" style={{ width: on ? "10%" : "0%" }} />
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-mute">
        <span>90% every holder</span>
        <span className="text-gold">10% sharp pot</span>
      </div>
    </div>
  );
}

const NUMBERS = [
  { value: 100, suffix: "", label: "points per holder, every night" },
  { value: CONVICTION_FLOOR, suffix: "%", label: "of the room before a line gets bet" },
  { value: MAX_FILLED_LINES, suffix: "", label: "lines at most, so the pot stays sharp" },
  { value: RANDOM_SAMPLES + 2, suffix: "", label: "balance checks a day, at random times" },
];

/** The rules that keep it fair, counting up as they arrive. */
export function Numbers() {
  return (
    <section className="py-20">
      <Reveal>
        <h2 className="max-w-2xl font-display text-5xl font-black uppercase leading-[0.9] sm:text-6xl">
          Rules a room <span className="text-volt">can&apos;t fudge.</span>
        </h2>
        <p className="mt-4 max-w-xl text-mute">Every number is enforced by the program or published for anyone to check.</p>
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
