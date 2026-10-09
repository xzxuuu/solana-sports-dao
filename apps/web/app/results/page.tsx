"use client";

import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { useTick } from "../../lib/useTick";
import { useEffect, useState } from "react";
import type { LeaderRow, MeView, RoundView, StatsView } from "@dao-bet/shared";
import { CountUp } from "../../components/CountUp";
import { Icon } from "../../components/Icon";
import { Leaderboard } from "../../components/Leaderboard";
import { MyPicks } from "../../components/MyPicks";
import { Figure, PageHeader } from "../../components/PageHeader";
import { PnlChart, type PnlPoint } from "../../components/PnlChart";
import { RoundCard } from "../../components/RoundCard";
import { RoundSkeleton } from "../../components/Skeleton";
import { api } from "../../lib/api";
import { dayNet, money, shortDate, usdc } from "../../lib/format";
import { useCurrentRound } from "../../lib/useRound";
import { readAuth, useVoter } from "../../lib/voter";

export default function ResultsPage() {
  const [rounds, setRounds] = useState<RoundView[] | null>(null);
  const [stats, setStats] = useState<StatsView | null>(null);
  const [board, setBoard] = useState<{ rows: LeaderRow[]; you: LeaderRow | null }>({ rows: [], you: null });
  const [error, setError] = useState("");
  const { voter } = useVoter();
  const { signMessage } = useWallet();
  const { round: current } = useCurrentRound();
  const [me, setMe] = useState<MeView | null>(null);
  const [auth, setAuth] = useState<Awaited<ReturnType<typeof readAuth>>>(undefined);
  // Results refresh on a timer, so a round that locks while the tab is open turns into its results without a reload.
  const tick = useTick(30_000);

  // Asked once: a declined read still shows the public parts (name, score); only open picks stay hidden.
  useEffect(() => {
    if (!voter) {
      setAuth(undefined);
      return;
    }
    let live = true;
    readAuth(voter, signMessage)
      .catch(() => undefined)
      .then((next) => live && setAuth(next));
    return () => {
      live = false;
    };
  }, [voter, signMessage]);

  useEffect(() => {
    // Another wallet's season never stays on screen after a disconnect or a switch.
    if (!voter) {
      setMe(null);
      return;
    }
    let live = true;
    api
      .me(voter, auth)
      .catch(() => null)
      .then((next) => live && setMe(next));
    return () => {
      live = false;
    };
  }, [voter, auth, tick]);

  useEffect(() => {
    let live = true;
    Promise.all([api.rounds(30), api.stats()])
      .then(([nextRounds, nextStats]) => {
        if (!live) return;
        setRounds(nextRounds);
        setStats(nextStats);
        setError("");
      })
      .catch((err: unknown) => live && setError(err instanceof Error ? err.message : "Results didn't load."));
    return () => {
      live = false;
    };
  }, [tick]);

  // The leaderboard marks your row, so it reloads when the wallet changes.
  useEffect(() => {
    api
      .leaderboard(voter ?? "")
      .then(setBoard)
      .catch(() => undefined);
  }, [voter, tick]);

  // Today's open round leads the list, so a day in progress is never missing.
  const listed = rounds && current?.status === "open" && !rounds.some((round) => round.roundId === current.roundId) ? [current, ...rounds] : rounds;
  const staked = stats ? usdc(stats.stakedUsdc) : 0;
  const paid = stats ? usdc(stats.paidUsdc) : 0;
  const net = paid - staked;
  const graded = stats ? stats.linesWon + stats.linesLost : 0;
  const points: PnlPoint[] = [];
  let running = 0;
  for (const round of [...(rounds ?? [])].reverse()) {
    if (round.status !== "settled") continue;
    const day = dayNet(round.bets);
    running += day;
    points.push({ label: `#${round.roundId} · ${shortDate(round.endTs)}`, net: day, total: running });
  }

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <PageHeader
        title="Results"
        figures={
          graded > 0 ? (
            <>
              <Figure label="Net" value={<CountUp value={net} format={(value) => money(value, { sign: true, cents: false })} />} tone={net > 0 ? "volt" : net < 0 ? "loss" : undefined} />
              <Figure label="Lines won" value={`${stats?.linesWon ?? 0}–${stats?.linesLost ?? 0}`} />
              <Figure label="Paid back" value={<CountUp value={paid} format={(value) => money(value, { cents: false })} />} />
            </>
          ) : null
        }
      >
        Every day the room bet, how each bet did, and who&apos;s picking best.
      </PageHeader>

      {error ? <p className="panel mt-8 p-5 text-loss">{error}</p> : null}

      {points.length > 1 ? (
        <section className="panel mt-8 p-5">
          <p className="eyebrow">
            Running total · {(rounds?.length ?? 0) >= 30 ? "last 30 days" : "all days"} · staked {money(staked, { cents: false })} all time
          </p>
          <PnlChart points={points} />
        </section>
      ) : null}

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <section className="space-y-5">
          {me ? (
            <div className="space-y-3">
              <h2 className="font-display text-xl font-black uppercase tracking-wide text-mute">Your picks</h2>
              <MyPicks rounds={me.rounds.slice(0, 3)} openHidden={me.openDayHidden} />
            </div>
          ) : null}
          <h2 className="pt-2 font-display text-xl font-black uppercase tracking-wide text-mute">Every day</h2>
          {listed === null && !error ? (
            [0, 1].map((key) => <RoundSkeleton key={key} />)
          ) : listed && listed.length === 0 ? (
            <div className="panel flex flex-col items-center px-6 py-16 text-center">
              <h2 className="font-display text-4xl font-black uppercase">No games yet</h2>
              <p className="mt-2 max-w-md text-mute">Today&apos;s games are being picked. Check back in a minute.</p>
              <Link href="/board" className="btn-volt mt-6">
                Make picks <Icon name="arrow" className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            listed?.map((round) => <RoundCard key={round.roundId} round={round} />)
          )}
        </section>
        <aside className="lg:sticky lg:top-24">
          <Leaderboard rows={board.rows} you={board.you} />
        </aside>
      </div>
    </div>
  );
}
