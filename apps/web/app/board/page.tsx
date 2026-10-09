"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { SPORT_LABELS, ballotMessage, groupGames, type Allocations, type GameView, type RoundView, type SportCategory } from "@dao-bet/shared";
import { burst } from "../../components/Confetti";
import { CountUp } from "../../components/CountUp";
import { useCountdown } from "../../components/Countdown";
import { GameCard } from "../../components/GameCard";
import { Icon } from "../../components/Icon";
import { Figure, PageHeader } from "../../components/PageHeader";
import { PointsRing, type RingSlice } from "../../components/PointsRing";
import { GameSkeleton, PanelSkeleton } from "../../components/Skeleton";
import { Ticket } from "../../components/Ticket";
import { api } from "../../lib/api";
import { readable } from "../../lib/color";
import { BRAND } from "../../lib/brand";
import { projectCrowd, sameAllocations, totalPoints } from "../../lib/book";
import { money, openPotUsd } from "../../lib/format";
import { useCurrentRound } from "../../lib/useRound";
import { forgetReadAuth, readAuth, signText, useVoter } from "../../lib/voter";

type Toast = { kind: "ok" | "error"; text: string };

export default function BoardPage() {
  const { round, loaded, error, setRound } = useCurrentRound();
  const { signMessage } = useWallet();
  const { setVisible: openWalletModal } = useWalletModal();
  const { voter, needsWallet, isWallet } = useVoter();
  const [name, setName] = useState("");
  const [weight, setWeight] = useState(1);
  const [saved, setSaved] = useState<Allocations>({});
  const [mine, setMine] = useState<Allocations>({});
  const [focus, setFocus] = useState<Record<number, number>>({});
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  // Whether the saved card is actually known: a wallet that declined the read has a card on the server we can't see.
  const [savedVisible, setSavedVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const { ms } = useCountdown(round?.endTs ?? null);
  const locked = !round || ms === 0;

  // Load your saved card once per round and voter; a new round (or wallet) starts you fresh.
  // Open picks are private, so a wallet proves it's asking (one signature a day) before they load.
  useEffect(() => {
    if (!voter || !round) return;
    const key = `${voter}:${round.roundId}`;
    if (loadedFor === key) return;
    // A new wallet or day starts empty, right away, so nothing of the last one stays on screen while this loads.
    setSaved({});
    setMine({});
    setFocus({});
    setSavedVisible(false);
    let cancelled = false;
    (async () => {
      const auth = await readAuth(voter, signMessage).catch(() => undefined);
      const ballot = await api.ballot(voter, auth).catch(() => null);
      if (cancelled) return;
      if (ballot && ballot.allocations !== null) {
        setSaved(ballot.allocations);
        setMine(ballot.allocations);
        setFocus({});
        setSavedVisible(true);
        setName(ballot.name);
        setWeight(Number(ballot.weight) || 1);
        setLoadedFor(key);
        return;
      }
      // Either the request failed or the server didn't accept the read. A remembered read that
      // was refused may just be stale or have a clock that's far off, so drop it.
      if (ballot?.allocations === null && auth) forgetReadAuth();
      // Indexes restart each day, so last round's picks would land on different games. Start empty.
      setSaved({});
      setMine({});
      setFocus({});
      setLoadedFor(key);
      setToast({
        kind: "error",
        text: auth || !voter.startsWith("test:")
          ? "Couldn't load your saved picks. Sign with your wallet to load them, or saving will replace them."
          : "Couldn't load your saved picks. Saving now will replace them.",
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [voter, round, loadedFor, signMessage]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(id);
  }, [toast]);

  const games = useMemo(() => (round ? groupGames(round.proposals) : []), [round]);
  // Busiest games first: where the money is, the market price is sharpest and the bet fills cleanest.
  const ranked = useMemo(() => [...games].sort((a, b) => b.volume - a.volume || a.gameStart.localeCompare(b.gameStart)), [games]);
  // Games that joined after the day's opening batch, which all land within minutes of the open.
  const firstAdded = useMemo(() => Math.min(...games.map((game) => new Date(game.addedAt).getTime())), [games]);
  const isNew = (game: GameView) => new Date(game.addedAt).getTime() - firstAdded > 5 * 60_000;
  const [sport, setSport] = useSportFilter();
  const sports = useMemo(() => {
    const counts = new Map<SportCategory, number>();
    for (const game of ranked) counts.set(game.sport, (counts.get(game.sport) ?? 0) + 1);
    return [...counts.entries()];
  }, [ranked]);
  // A remembered sport that isn't on today's slate falls back to everything.
  const activeSport = sport && sports.some(([key]) => key === sport) ? sport : null;
  const shown = activeSport ? ranked.filter((game) => game.sport === activeSport) : ranked;
  // Without the saved card in view, a projection would count it twice, so the room is shown as the server has it.
  const projected = useMemo(
    () => (round ? (savedVisible || !isWallet ? projectCrowd(round, saved, mine, weight) : round.proposals) : []),
    [round, saved, mine, weight, savedVisible, isWallet],
  );
  // Hidden until enough people have picked: a projection off the server's zeros would read as the room backing you.
  const crowd = useMemo(() => new Map(round?.roomShown ? projected.map((proposal) => [proposal.index, proposal.crowd]) : []), [projected, round?.roomShown]);
  const total = totalPoints(mine);
  const remaining = 100 - total;
  const dirty = !sameAllocations(saved, mine);
  const hasSaved = totalPoints(saved) > 0;

  const selectedSide = (game: GameView): number | null => {
    const withPoints = game.sides.find((side) => (mine[String(side.index)] ?? 0) > 0);
    return withPoints?.index ?? focus[game.game] ?? null;
  };

  function selectSide(game: GameView, index: number) {
    const other = game.sides.find((side) => side.index !== index)!;
    const moving = mine[String(other.index)] ?? 0;
    setFocus((current) => ({ ...current, [game.game]: index }));
    setMine((current) => {
      const next = { ...current };
      delete next[String(other.index)];
      const free = 100 - totalPoints(next);
      if (moving > 0) next[String(index)] = moving;
      else if ((next[String(index)] ?? 0) === 0 && free > 0) next[String(index)] = Math.min(10, free);
      return next;
    });
  }

  function setPoints(index: number, value: number) {
    setMine((current) => {
      const have = current[String(index)] ?? 0;
      const free = 100 - totalPoints(current);
      const clamped = Math.max(0, Math.min(have + free, Math.round(value)));
      const next = { ...current };
      if (clamped === 0) delete next[String(index)];
      else next[String(index)] = clamped;
      return next;
    });
  }

  /** Split 100 points evenly (in fives) across every side you've picked. */
  function evenSplit() {
    const picked = games.flatMap((game) => {
      const side = selectedSide(game);
      return side === null ? [] : [side];
    });
    if (picked.length === 0) return;
    const base = Math.floor(100 / picked.length / 5) * 5;
    let left = 100 - base * picked.length;
    const next: Allocations = {};
    for (const index of picked) {
      const extra = left > 0 ? 5 : 0;
      left -= extra;
      next[String(index)] = base + extra;
    }
    setMine(next);
  }

  /** Send your saved card to the share sheet, or the clipboard where there isn't one. */
  async function share() {
    if (!round) return;
    const lines = picks
      .slice()
      .sort((a, b) => b.value - a.value)
      .map(({ side, value }) => `${String(value).padStart(3)}  ${side.team} over ${side.opponent}`);
    const url = `${window.location.origin}/board`;
    const text = [`My ${BRAND.name} picks for day ${round.roundId}:`, ...lines, "", "Make yours:"].join("\n");
    try {
      if (navigator.share) {
        await navigator.share({ title: `My ${BRAND.name} picks`, text, url });
        return;
      }
      await navigator.clipboard.writeText(`${text} ${url}`);
      setToast({ kind: "ok", text: "Picks copied. Paste them anywhere." });
    } catch (err) {
      // Closing the share sheet isn't an error worth showing.
      if (err instanceof Error && err.name === "AbortError") return;
      setToast({ kind: "error", text: "Couldn't share from this browser." });
    }
  }

  async function save(origin: HTMLElement | null) {
    if (needsWallet) {
      openWalletModal(true);
      return;
    }
    if (!round || !voter || total !== 100) return;
    // Nothing is saved until this wallet's card has loaded (or failed to, with the warning shown), so one wallet's picks can't go out under another's signature.
    if (loadedFor !== `${voter}:${round.roundId}`) return;
    setSaving(true);
    try {
      if (isWallet) {
        // A free signature, not a transaction. Once the token is live, the server weighs it by this wallet's holdings.
        const signedAt = new Date().toISOString();
        const site = window.location.host;
        const signature = await signText(signMessage, ballotMessage({ roundId: round.roundId, allocations: mine, signedAt, site }));
        setRound(await api.saveBallot(voter, mine, { signedAt, signature, site }));
      } else {
        setRound(await api.saveBallot(voter, mine));
      }
      setSaved(mine);
      const rect = origin?.getBoundingClientRect();
      burst(rect ? rect.left + rect.width / 2 : undefined, rect ? rect.top : undefined);
      setToast({ kind: "ok", text: hasSaved ? "Picks updated." : "You're in. Watch the room's bet take shape." });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "Couldn't save your picks." });
    } finally {
      setSaving(false);
    }
  }

  const slices: RingSlice[] = games.flatMap((game) =>
    game.sides.flatMap((side) => {
      const value = mine[String(side.index)] ?? 0;
      return value > 0 ? [{ key: String(side.index), value, color: readable(side.teamColor), label: side.team }] : [];
    }),
  );
  const picks = games.flatMap((game) =>
    game.sides.flatMap((side) => {
      const value = mine[String(side.index)] ?? 0;
      return value > 0 ? [{ side, value }] : [];
    }),
  );

  const saveLabel = saving
    ? isWallet
      ? "Approve in your wallet…"
      : "Locking in…"
    : locked
      ? "Picks are locked"
      : needsWallet
        ? "Connect wallet to pick"
        : total !== 100
          ? remaining > 0
            ? `${remaining} points to place`
            : "Over 100"
          : dirty
            ? hasSaved
              ? "Update my picks"
              : "Lock in my picks"
            : "Picks saved";
  const canSave = !saving && !locked && (needsWallet || (total === 100 && dirty));

  const panel = (
    <PointsPanel
      slices={slices}
      picks={picks}
      remaining={remaining}
      saveLabel={saveLabel}
      canSave={canSave}
      saved={!dirty && hasSaved}
      onSave={save}
      onReset={() => {
        setMine(saved);
        setFocus({});
      }}
      onClear={() => {
        setMine({});
        setFocus({});
      }}
      onEven={evenSplit}
      onShare={share}
      dirty={dirty}
    />
  );

  return (
    <div className="mx-auto max-w-6xl px-4 pb-28 sm:px-6 lg:pb-0">
      <Masthead round={round} name={name} />

      {!loaded ? (
        <BoardSkeleton />
      ) : error && !round ? (
        <Empty icon="shield" title="Couldn't load the games" body={error} />
      ) : !round ? (
        <Empty icon="clock" title="The next games are on their way" body="New picks open as soon as Polymarket lists the next games. Check back in a minute." />
      ) : games.length === 0 ? (
        <Empty icon="clock" title="No games yet" body="Games starting in the 24 hours after picks lock show up here as Polymarket lists them." />
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
          {error ? <p className="text-xs text-loss lg:col-span-2">Couldn&apos;t refresh the odds just now. Showing the last ones we had.</p> : null}
          <div className="space-y-8">
            <section>
              <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                <h2 className="font-display text-xl font-black uppercase tracking-wide text-mute">Most bet first</h2>
                <p className="text-xs text-mute">Ranked by money bet on Polymarket in the last day</p>
              </div>
              {sports.length > 1 ? (
                <div className="scroll-row mb-4" role="group" aria-label="Filter by sport">
                  <SportChip active={activeSport === null} onClick={() => setSport(null)} count={ranked.length}>
                    All
                  </SportChip>
                  {sports.map(([key, count]) => (
                    <SportChip key={key} active={activeSport === key} onClick={() => setSport(key)} count={count}>
                      {SPORT_LABELS[key]}
                    </SportChip>
                  ))}
                </div>
              ) : null}
              <div className="space-y-4">
                {shown.map((game, position) => (
                  <div key={game.game} className="animate-rise" style={{ animationDelay: `${position * 60}ms` }}>
                    <GameCard
                      game={game}
                      rank={ranked.indexOf(game) + 1}
                      isNew={isNew(game)}
                      roundId={round.roundId}
                      lockTs={round.endTs}
                      crowd={crowd}
                      pickers={round.voters}
                      roomShown={round.roomShown}
                      points={mine}
                      selected={selectedSide(game)}
                      remaining={remaining}
                      locked={locked}
                      onSelect={(index) => selectSide(game, index)}
                      onPoints={setPoints}
                    />
                  </div>
                ))}
              </div>
            </section>
            <div className="lg:hidden">
              <Ticket round={round} proposals={projected} />
            </div>
          </div>
          <aside className="hidden space-y-5 lg:sticky lg:top-24 lg:block">
            {panel}
            <Ticket round={round} proposals={projected} />
          </aside>
        </div>
      )}

      {round && games.length > 0 ? (
        <MobileBar slices={slices} remaining={remaining} picks={picks.length} saveLabel={saveLabel} canSave={canSave} onSave={save} />
      ) : null}

      {toast ? (
        <div
          role="status"
          className={`fixed left-1/2 top-28 z-50 w-[min(92vw,420px)] -translate-x-1/2 animate-rise rounded-xl border px-4 py-3 text-sm shadow-2xl sm:top-20 ${
            toast.kind === "ok" ? "border-volt/50 bg-night/90 text-ink" : "border-loss/60 bg-night/90 text-loss"
          }`}
        >
          <span className="flex items-center gap-2">
            <Icon name={toast.kind === "ok" ? "check" : "x"} className={`h-4 w-4 shrink-0 ${toast.kind === "ok" ? "text-volt" : ""}`} strokeWidth={3} />
            {toast.text}
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** The board's masthead: what this is, when it locks, and what's riding on it. */
function Masthead({ round, name }: { round: RoundView | null; name: string }) {
  const potUsd = round ? openPotUsd(round) : 0;
  const { ms, parts } = useCountdown(round?.endTs ?? null);
  return (
    <PageHeader
      title="Tonight's games"
      figures={
        <>
          <Figure label="Locks in" value={round ? (ms > 0 ? parts.join(":") : "Locked") : "—"} tone={round !== null && ms > 0 && ms < 3_600_000 ? "flare" : undefined} />
          <Figure label="On the line" value={round ? <CountUp value={potUsd} format={(value) => money(value, { cents: false })} /> : "—"} />
          <Figure label="Pickers" value={round ? String(round.voters) : "—"} />
        </>
      }
    >
      <span className="mr-2 inline-flex items-center gap-1.5 align-middle text-[13px] font-medium text-ice">
        <span className="h-1.5 w-1.5 animate-blink rounded-full bg-ice" />
        Live odds
      </span>
      {round ? `Day ${round.roundId}` : "Loading"}
      {name ? (
        <>
          {" "}
          · picking as{" "}
          <Link href="/winnings" className="text-ink underline decoration-line underline-offset-4 hover:decoration-volt">
            {name}
          </Link>
        </>
      ) : null}
      {" · "}
      <Link href="/docs#rule" className="text-ink underline decoration-line underline-offset-4 hover:decoration-volt">
        how the bet is built
      </Link>
      <span className="mt-2 block max-w-2xl text-sm leading-relaxed">
        Your picks don&apos;t move the odds. The room&apos;s bets go in just before each game starts. Watch for games where the{" "}
        <span className="text-flare">room</span> and the <span className="text-ice">market</span> disagree.
      </span>
    </PageHeader>
  );
}

function PointsPanel({
  slices,
  picks,
  remaining,
  saveLabel,
  canSave,
  saved,
  dirty,
  onSave,
  onReset,
  onClear,
  onEven,
  onShare,
}: {
  slices: RingSlice[];
  picks: { side: GameView["sides"][number]; value: number }[];
  remaining: number;
  saveLabel: string;
  canSave: boolean;
  saved: boolean;
  dirty: boolean;
  onSave: (origin: HTMLElement | null) => void;
  onReset: () => void;
  onClear: () => void;
  onEven: () => void;
  onShare: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div className="panel p-5">
      <div className="flex items-center gap-5">
        <PointsRing slices={slices}>
          {remaining === 0 ? (
            <div>
              <div className="numeral text-5xl leading-none text-volt">100</div>
              <div className="eyebrow mt-1 text-volt">Ready</div>
            </div>
          ) : (
            <div>
              <div key={remaining} className={`numeral animate-pop text-5xl leading-none ${remaining < 0 ? "text-loss" : ""}`}>{remaining}</div>
              <div className="eyebrow mt-1">points left</div>
            </div>
          )}
        </PointsRing>
        <div className="min-w-0 flex-1">
          <p className="eyebrow mb-2">Your card</p>
          {picks.length === 0 ? (
            <p className="text-sm leading-relaxed text-mute">Tap a team to drop your first points on it.</p>
          ) : (
            <ul className="space-y-1.5">
              {picks.map(({ side, value }) => (
                <li key={side.index} className="flex items-center gap-2 text-sm">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: readable(side.teamColor) }} />
                  <span className="truncate font-semibold">{side.team}</span>
                  <span className="numeral ml-auto text-lg">{value}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <button
        ref={button}
        type="button"
        disabled={!canSave}
        onClick={() => onSave(button.current)}
        className={`btn-volt mt-5 w-full ${saved && !dirty ? "!border !border-volt/50 !bg-volt/10 !text-volt !opacity-100" : ""}`}
      >
        {saved && !dirty ? <Icon name="check" className="h-5 w-5" strokeWidth={3} /> : <Icon name="bolt" className="h-4 w-4" />}
        {saveLabel}
      </button>
      <div className="mt-3 flex items-center justify-between gap-2">
        <button type="button" onClick={onEven} disabled={picks.length === 0} className="text-[13px] font-medium text-mute hover:text-ink disabled:opacity-30">
          Even split
        </button>
        <div className="flex gap-3">
          {dirty ? (
            <button type="button" onClick={onReset} className="text-[13px] font-medium text-mute hover:text-ink">
              Undo changes
            </button>
          ) : saved ? (
            <button type="button" onClick={onShare} className="text-[13px] font-medium text-volt hover:text-ink">
              Share picks
            </button>
          ) : null}
          <button type="button" onClick={onClear} disabled={picks.length === 0} className="text-[13px] font-medium text-mute hover:text-loss disabled:opacity-30">
            Clear
          </button>
        </div>
      </div>
    </div>
  );
}

function MobileBar({
  slices,
  remaining,
  picks,
  saveLabel,
  canSave,
  onSave,
}: {
  slices: RingSlice[];
  remaining: number;
  picks: number;
  saveLabel: string;
  canSave: boolean;
  onSave: (origin: HTMLElement | null) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-night/85 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl lg:hidden">
      <div className="mx-auto flex max-w-xl items-center gap-3">
        <PointsRing slices={slices} size={52}>
          <span className={`numeral text-lg ${remaining === 0 ? "text-volt" : ""}`}>{remaining === 0 ? "✓" : remaining}</span>
        </PointsRing>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="font-display text-lg font-black uppercase">{remaining === 0 ? "All 100 points used" : `${remaining} left`}</p>
          <p className="text-xs tabular-nums text-mute">{picks} {picks === 1 ? "pick" : "picks"}</p>
        </div>
        <button
          ref={button}
          type="button"
          disabled={!canSave}
          onClick={() => onSave(button.current)}
          className={`btn-volt px-5 py-2.5 text-base ${saveLabel === "Picks saved" ? "!border !border-volt/50 !bg-volt/10 !text-volt !opacity-100" : ""}`}
        >
          {canSave ? "Lock in" : saveLabel === "Picks saved" ? (
            <>
              <Icon name="check" className="h-4 w-4" strokeWidth={3} /> Saved
            </>
          ) : (
            "Save"
          )}
        </button>
      </div>
    </div>
  );
}

function Empty({ icon, title, body }: { icon: "shield" | "clock"; title: string; body: string }) {
  return (
    <div className="panel mt-10 flex flex-col items-center px-6 py-16 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl border border-line bg-raised text-mute">
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <h2 className="mt-5 font-display text-4xl font-black uppercase">{title}</h2>
      <p className="mt-2 max-w-md text-mute">{body}</p>
    </div>
  );
}

function BoardSkeleton() {
  return (
    <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]" role="status">
      <span className="sr-only">Loading tonight&apos;s games</span>
      <div className="space-y-4">
        {[0, 1, 2].map((key) => (
          <GameSkeleton key={key} />
        ))}
      </div>
      <div className="hidden space-y-5 lg:block">
        <PanelSkeleton height="h-64" />
        <PanelSkeleton height="h-80" />
      </div>
    </div>
  );
}

const SPORT_KEY = "lockroom:sport";

/** The board's sport filter, remembered in this browser. Storage can be unavailable, so it's best-effort. */
function useSportFilter(): [SportCategory | null, (sport: SportCategory | null) => void] {
  const [sport, setSport] = useState<SportCategory | null>(null);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SPORT_KEY);
      if (saved) setSport(saved as SportCategory);
    } catch {
      // Private mode or blocked storage: start from All.
    }
  }, []);
  const choose = (next: SportCategory | null) => {
    setSport(next);
    try {
      if (next) window.localStorage.setItem(SPORT_KEY, next);
      else window.localStorage.removeItem(SPORT_KEY);
    } catch {
      // Not remembered; the filter still works for this visit.
    }
  };
  return [sport, choose];
}

function SportChip({ active, count, onClick, children }: { active: boolean; count: number; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition ${
        active ? "border-volt bg-volt/10 text-volt" : "border-line text-ink/80 hover:border-mute/60 hover:text-ink"
      }`}
    >
      {children}
      <span className={`text-xs tabular-nums ${active ? "text-volt/70" : "text-mute"}`}>{count}</span>
    </button>
  );
}
