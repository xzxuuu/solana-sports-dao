"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { StatsView } from "@dao-bet/shared";
import { SlateBoard } from "../components/SlateBoard";
import { api } from "../lib/api";
import { BRAND } from "../lib/brand";
import { money, usdc } from "../lib/format";
import { useCurrentRound } from "../lib/useRound";

const STEPS = [
  { n: "01", title: `Hold ${BRAND.ticker}`, body: "Your tokens are your seat and your share." },
  { n: "02", title: "Call the slate", body: "Spread 100 points across tonight's games." },
  { n: "03", title: "The locks get bet", body: "The crowd's three surest calls take the pot." },
  { n: "04", title: "Collect on wins", body: "Payouts go to every holder. Picking pays extra." },
];

export default function LandingPage() {
  const { round, loaded } = useCurrentRound();
  const [stats, setStats] = useState<StatsView | null>(null);
  useEffect(() => {
    api.stats().then(setStats).catch(() => setStats(null));
  }, []);
  const graded = stats ? stats.linesWon + stats.linesLost : 0;

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <section className="grid items-center gap-12 pb-20 pt-14 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:pt-24">
        <div className="animate-rise">
          <p className="text-xs font-medium text-mute">
            {BRAND.ticker} <span className="mx-2 text-line">/</span> Season zero
          </p>
          <h1 className="mt-6 font-display text-[76px] font-black uppercase leading-[0.8] tracking-tight sm:text-[120px]">
            Only the
            <br />
            locks get <span className="text-volt">bet.</span>
          </h1>
          <p className="mt-8 max-w-md text-lg leading-relaxed text-mute">
            Holders spread 100 points across tonight&apos;s games. The calls the whole room agrees on get bet with the token&apos;s fees.
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-6">
            <Link href="/board" className="btn-volt px-7 py-4 text-xl">
              Make tonight&apos;s picks
            </Link>
            <Link href="/docs" className="font-display text-lg font-bold uppercase tracking-wider text-mute underline-offset-8 transition hover:text-ink hover:underline">
              How it works
            </Link>
          </div>
        </div>

        <div className="animate-rise [animation-delay:120ms]">
          {round && round.proposals.length > 0 ? (
            <SlateBoard round={round} />
          ) : (
            <div className="grid aspect-[4/3] place-items-center rounded-2xl border border-line bg-surface/90">
              <p className="text-xs font-medium text-mute">
                {loaded ? "Tonight's slate is being drawn" : "Loading tonight"}
              </p>
            </div>
          )}
        </div>
      </section>

      <section className="border-t border-line/70 py-16">
        <ol className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step) => (
            <li key={step.n}>
              <p className="numeral text-base text-volt">{step.n}</p>
              <h2 className="mt-3 font-display text-3xl font-black uppercase leading-none">{step.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-mute">{step.body}</p>
            </li>
          ))}
        </ol>
        <Link href="/docs" className="mt-10 inline-block text-xs font-medium text-mute hover:text-ink">
          The fine print →
        </Link>
      </section>

      {stats && graded > 0 ? (
        <section className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line md:grid-cols-4">
          <Figure label="Lines won" value={`${stats.linesWon}/${graded}`} />
          <Figure label="Paid back" value={money(usdc(stats.paidUsdc), { cents: false })} accent />
          <Figure label="Days bet" value={String(stats.rounds)} />
          <Figure label="Pickers" value={String(stats.pickers)} />
        </section>
      ) : null}
    </div>
  );
}

function Figure({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="bg-surface px-6 py-7">
      <p className={`numeral text-5xl leading-none ${accent ? "text-volt" : ""}`}>{value}</p>
      <p className="mt-3 text-xs font-medium text-mute">{label}</p>
    </div>
  );
}
