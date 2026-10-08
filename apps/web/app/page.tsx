"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { StatsView } from "@dao-bet/shared";
import { EdgeSection, FinalCall, LiveStrip, Numbers, Story } from "../components/Landing";
import { CountIn, Reveal, Tilt } from "../components/Motion";
import { RuleDemo } from "../components/RuleDemo";
import { SlateBoard } from "../components/SlateBoard";
import { api } from "../lib/api";
import { BRAND } from "../lib/brand";
import { LIVE, money, usdc } from "../lib/format";
import { useCurrentRound } from "../lib/useRound";

const HEADLINE = ["Only the", "locks get", "bet."];

export default function LandingPage() {
  const { round, loaded } = useCurrentRound();
  const [stats, setStats] = useState<StatsView | null>(null);
  useEffect(() => {
    api.stats().then(setStats).catch(() => setStats(null));
  }, []);
  const graded = stats ? stats.linesWon + stats.linesLost : 0;

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <section className="relative isolate">
        <div className="floodlights -z-10" />
        <div className="aurora -z-10 -right-24 top-24 h-[30rem] w-[30rem]" />
        <div className="grid items-center gap-12 pb-10 pt-14 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:pt-24">
          <div>
            <p className="animate-rise text-xs font-medium text-mute">
              {BRAND.ticker} <span className="mx-2 text-line">/</span> Season zero
            </p>
            <h1 className="mt-6 font-display text-[76px] font-black uppercase leading-[0.8] tracking-tight sm:text-[120px]">
              {HEADLINE.map((line, index) => (
                <span key={line} className="line-mask">
                  <span style={{ "--delay": `${120 + index * 110}ms` } as React.CSSProperties} className={index === 2 ? "text-volt" : undefined}>
                    {line}
                  </span>
                </span>
              ))}
            </h1>
            <p className="mt-8 max-w-md animate-rise text-lg leading-relaxed text-mute [animation-delay:500ms]">
              Holders spread 100 points across tonight&apos;s games. The calls the whole room agrees on get bet with the token&apos;s fees.
            </p>
            <div className="mt-10 flex animate-rise flex-wrap items-center gap-6 [animation-delay:640ms]">
              <Link href="/board" className="btn-volt sheen px-7 py-4 text-xl">
                Make tonight&apos;s picks
              </Link>
              <Link href="/docs" className="font-display text-lg font-bold uppercase tracking-wider text-mute underline-offset-8 transition hover:text-ink hover:underline">
                How it works
              </Link>
            </div>
            <p className="mt-6 flex animate-rise items-center gap-2 text-xs text-mute [animation-delay:760ms]">
              <span className="h-1.5 w-1.5 rounded-full bg-volt" />
              {LIVE ? "Real games, real Polymarket prices, paid in USDC." : "Practice season: free to play, real games and prices, no money yet."}
            </p>
          </div>

          <div className="animate-rise [animation-delay:300ms]">
            <div className="animate-float [--tilt:0deg]">
              <Tilt>
                {round && round.proposals.length > 0 ? (
                  <SlateBoard round={round} />
                ) : (
                  <div className="grid aspect-[4/3] place-items-center rounded-2xl border border-line bg-surface/90">
                    <p className="text-xs font-medium text-mute">{loaded ? "Tonight's slate is being drawn" : "Loading tonight"}</p>
                  </div>
                )}
              </Tilt>
            </div>
          </div>
        </div>
      </section>

      <LiveStrip round={round} />

      <Story />

      <EdgeSection round={round} />

      <section className="py-20">
        <Reveal>
          <p className="eyebrow">Try the rule</p>
          <h2 className="mt-3 max-w-3xl font-display text-5xl font-black uppercase leading-[0.9] sm:text-6xl">
            Drag the crowd. <span className="text-mute">Watch the ticket.</span>
          </h2>
          <p className="mt-4 max-w-xl text-mute">This is the same code that builds the real bet every night.</p>
        </Reveal>
        <Reveal delay={120} className="mt-10">
          <RuleDemo />
        </Reveal>
      </section>

      <Numbers />

      {stats && graded > 0 ? (
        <section className="pb-8">
          <Reveal>
            <p className="eyebrow">So far</p>
          </Reveal>
          <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line md:grid-cols-4">
            <Figure label="Lines won" value={<>{stats.linesWon}/{graded}</>} />
            <Figure label="Paid back" value={<CountIn value={usdc(stats.paidUsdc)} format={(n) => money(n, { cents: false })} />} accent />
            <Figure label="Days bet" value={<CountIn value={stats.rounds} />} />
            <Figure label="Pickers" value={<CountIn value={stats.pickers} />} />
          </div>
        </section>
      ) : null}

      <FinalCall round={round} />
    </div>
  );
}

function Figure({ label, value, accent = false }: { label: string; value: React.ReactNode; accent?: boolean }) {
  return (
    <div className="bg-surface px-6 py-7">
      <p className={`numeral text-5xl leading-none ${accent ? "text-volt" : ""}`}>{value}</p>
      <p className="mt-3 text-xs font-medium text-mute">{label}</p>
    </div>
  );
}
