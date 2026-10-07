"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { PublicKey } from "@solana/web3.js";
import { cleanNickname, nameMessage, type ClaimView, type MeView, type TreasuryView } from "@dao-bet/shared";
import { burst } from "../../components/Confetti";
import { CountUp } from "../../components/CountUp";
import { Icon } from "../../components/Icon";
import { PageHeader } from "../../components/PageHeader";
import { TreasuryPanel } from "../../components/Treasury";
import { associatedTokenAddress, claimAll, hexToBytes, useDaoProgram } from "../../lib/anchor";
import { api } from "../../lib/api";
import { LIVE, money, shortDate, signed, usdc } from "../../lib/format";
import { signText, useVoter } from "../../lib/voter";

const GOVERNANCE_MINT = process.env.NEXT_PUBLIC_GOVERNANCE_MINT ?? "";
const USDC_MINT = process.env.NEXT_PUBLIC_USDC_MINT ?? "";

export default function WinningsPage() {
  const { voter } = useVoter();
  const [me, setMe] = useState<MeView | null>(null);
  const [treasury, setTreasury] = useState<TreasuryView | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.treasury().then(setTreasury).catch(() => setTreasury(null));
  }, []);

  useEffect(() => {
    if (!voter) return;
    api
      .me(voter)
      .then(setMe)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Your season didn't load."));
  }, [voter]);

  const picks = me?.rounds.flatMap((round) => round.picks) ?? [];
  const graded = picks.filter((pick) => pick.result === "won" || pick.result === "lost");
  const hits = graded.filter((pick) => pick.result === "won").length;

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <PageHeader title="Winnings">What the treasury has bet and paid back, and what&apos;s yours to collect.</PageHeader>

      <div className="mt-10">
        <TreasuryPanel treasury={treasury} />
      </div>

      <div className="mt-16 border-t border-line/70 pt-10">
        <p className="eyebrow">Just you</p>
        <h2 className="mt-1 font-display text-5xl font-black uppercase leading-none">Your season</h2>
      </div>

      {error ? <p className="panel mt-8 p-5 text-loss">{error}</p> : null}

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        <div className="space-y-6">
          <section className="panel relative overflow-hidden p-6">
            <NameEditor name={me?.name ?? ""} onRenamed={(name) => setMe((current) => (current ? { ...current, name } : current))} />
            <div className="relative mt-6 grid grid-cols-3 gap-3">
              <Metric label="Score" accent={me && me.score > 0 ? "text-volt" : me && me.score < 0 ? "text-loss" : ""}>
                <CountUp value={me?.score ?? 0} format={(value) => signed(value)} />
              </Metric>
              <Metric label="Rank">{me?.rank ? `#${me.rank}` : "—"}</Metric>
              <Metric label="Hit rate">{graded.length > 0 ? `${Math.round((hits / graded.length) * 100)}%` : "—"}</Metric>
            </div>
            <p className="relative mt-4 text-xs text-mute">
              Scored at closing odds.{" "}
              <Link href="/docs#payouts" className="underline decoration-line underline-offset-4 hover:text-ink">
                How scoring works
              </Link>
            </p>
          </section>

          <section>
            <h2 className="mb-4 font-display text-xl font-black uppercase tracking-wide text-mute">Your cards</h2>
            {me && me.rounds.length === 0 ? (
              <div className="panel px-6 py-12 text-center">
                <p className="font-display text-3xl font-black uppercase">No cards yet</p>
                <p className="mt-2 text-mute">Fill out today&apos;s slate and your picks show up here, graded as the games finish.</p>
                <Link href="/board" className="btn-volt mt-6">
                  Make picks <Icon name="arrow" className="h-4 w-4" />
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                {(me?.rounds ?? []).map((round) => (
                  <article key={round.roundId} className="panel p-5">
                    <div className="flex items-center justify-between">
                      <p className="font-display text-xl font-black uppercase">
                        <span className="text-mute">#{round.roundId}</span> · {shortDate(round.endTs)}
                      </p>
                      {round.score === null ? (
                        <span className="chip">{new Date(round.endTs) > new Date() ? "Open" : "Waiting on games"}</span>
                      ) : (
                        <span className={`numeral text-2xl ${round.score >= 0 ? "text-volt" : "text-loss"}`}>{signed(round.score)}</span>
                      )}
                    </div>
                    <ul className="mt-4 space-y-2">
                      {round.picks.map((pick) => (
                        <li key={pick.index} className="flex items-center gap-3">
                          <span className="numeral w-10 text-right text-xl">{pick.percent}</span>
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-night">
                            <div
                              className={`h-full rounded-full ${pick.result === "won" ? "bg-volt" : pick.result === "lost" ? "bg-loss/70" : "bg-mute/50"}`}
                              style={{ width: `${pick.percent}%` }}
                            />
                          </div>
                          <span className="w-40 truncate text-sm sm:w-56">
                            <b className="font-semibold">{pick.team}</b> <span className="text-mute">over {pick.opponent}</span>
                          </span>
                          <ResultChip result={pick.result} />
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="lg:sticky lg:top-24">
          <Collect />
        </aside>
      </div>
    </div>
  );
}

function NameEditor({ name, onRenamed }: { name: string; onRenamed: (name: string) => void }) {
  const { voter } = useVoter();
  const { signMessage } = useWallet();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  async function save() {
    try {
      if (!voter) throw new Error("Connect your wallet first.");
      const name = cleanNickname(draft);
      if (!name) throw new Error("Use 2 to 24 letters, numbers, or spaces.");
      // A wallet's address is public, so renaming it takes that wallet's signature.
      let signed: { signedAt: string; signature: string } | undefined;
      if (LIVE) {
        const signedAt = new Date().toISOString();
        signed = { signedAt, signature: await signText(signMessage, nameMessage({ name, signedAt })) };
      }
      const result = await api.rename(voter, name, signed);
      onRenamed(result.name);
      setEditing(false);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "That name didn't stick.");
    }
  }

  return (
    <div className="relative">
      <p className="eyebrow">Picking as</p>
      {editing ? (
        <form
          className="mt-2 flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <input
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            value={draft}
            maxLength={24}
            onChange={(event) => setDraft(event.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-line bg-night px-3 py-2 font-display text-3xl font-black uppercase outline-none focus:border-volt"
            aria-label="Leaderboard name"
          />
          <button type="submit" className="btn-volt px-4 py-2 text-base">
            Save
          </button>
          <button type="button" onClick={() => setEditing(false)} className="btn-ghost px-4 py-2 text-base">
            Cancel
          </button>
          {error ? <p className="w-full text-sm text-loss">{error}</p> : null}
        </form>
      ) : (
        <div className="mt-1 flex items-center gap-3">
          <p className="font-display text-4xl font-black uppercase leading-none sm:text-5xl">{name || "…"}</p>
          <button
            type="button"
            onClick={() => {
              setDraft(name);
              setEditing(true);
            }}
            className="grid h-9 w-9 place-items-center rounded-full border border-line text-mute hover:border-volt hover:text-volt"
            aria-label="Change your leaderboard name"
          >
            <Icon name="pencil" className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}

function Collect() {
  const { publicKey } = useWallet();
  const { connection } = useConnection();
  const loadProgram = useDaoProgram();
  const [claim, setClaim] = useState<ClaimView | null>(null);
  const [tokens, setTokens] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.claim(publicKey?.toBase58()).then(setClaim).catch(() => setClaim(null));
  }, [publicKey]);

  useEffect(() => {
    if (!publicKey || !GOVERNANCE_MINT) {
      setTokens(null);
      return;
    }
    connection
      .getTokenAccountBalance(associatedTokenAddress(new PublicKey(GOVERNANCE_MINT), publicKey))
      .then((balance) => setTokens(balance.value.uiAmountString ?? "0"))
      .catch(() => setTokens("0"));
  }, [connection, publicKey]);

  async function collect(event: React.MouseEvent<HTMLButtonElement>) {
    const origin = event.currentTarget.getBoundingClientRect();
    setMessage("");
    if (!publicKey || !loadProgram || !claim || claim.claims.length === 0) return;
    if (!USDC_MINT) {
      setMessage("NEXT_PUBLIC_USDC_MINT isn't set, so there's nothing to claim against.");
      return;
    }
    setBusy(true);
    try {
      // One wallet approval covers every outstanding day.
      await claimAll({
        program: await loadProgram(),
        claimant: publicKey,
        usdcMint: new PublicKey(USDC_MINT),
        claims: claim.claims.map((next) => ({ roundId: next.roundId, amount: next.amount, proof: next.proof.map(hexToBytes) })),
      });
      burst(origin.left + origin.width / 2, origin.top);
      setMessage(`Collected ${money(usdc(claim.claimableUsdc))}.`);
      setClaim(await api.claim(publicKey.toBase58()));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "The claim didn't go through.");
    } finally {
      setBusy(false);
    }
  }

  const claimable = claim ? usdc(claim.claimableUsdc) : 0;

  return (
    <section className="panel overflow-hidden">
      <div className="border-b border-line p-6">
        <p className="eyebrow flex items-center gap-1.5 text-volt">
          <Icon name="coins" className="h-3.5 w-3.5" /> Collect
        </p>
        <p className="numeral mt-3 text-6xl leading-none">
          <CountUp value={claimable} format={(value) => money(value, { cents: true })} />
        </p>
        <p className="mt-1 text-xs font-medium text-mute">ready for this wallet</p>
      </div>
      <div className="space-y-3 p-6 pt-4">
        <Row label="Tokens held" value={publicKey ? (GOVERNANCE_MINT ? tokens ?? "…" : "Mint not set") : "Connect wallet"} />
        <Row label="Paid to holders, all time" value={claim ? money(usdc(claim.totalDistributedUsdc)) : "—"} />
        {publicKey ? (
          <button type="button" onClick={collect} disabled={busy || claimable <= 0} className="btn-volt w-full">
            {busy ? "Collecting…" : claimable > 0 ? `Collect ${money(claimable)}` : "Nothing to collect yet"}
          </button>
        ) : (
          <div className="flex justify-center pt-1">
            <WalletMultiButton />
          </div>
        )}
        {message ? <p className="text-sm text-mute">{message}</p> : null}
        <p className="border-t border-line/60 pt-3 text-xs leading-relaxed text-mute">
          {LIVE ? "Paid in USDC. Claims stack and never expire." : "Practice season: no money moves yet."}{" "}
          <Link href="/docs#payouts" className="underline decoration-line underline-offset-4 hover:text-ink">
            Payouts
          </Link>
        </p>
      </div>
    </section>
  );
}

function Metric({ label, children, accent = "" }: { label: string; children: React.ReactNode; accent?: string }) {
  return (
    <div className="rounded-2xl border border-line/70 bg-night/40 p-4">
      <p className="eyebrow">{label}</p>
      <p className={`numeral mt-1 text-4xl leading-none ${accent}`}>{children}</p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between border-b border-line/50 pb-3 text-sm">
      <span className="text-mute">{label}</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}

function ResultChip({ result }: { result: "won" | "lost" | "void" | null }) {
  if (result === "won") return <span className="w-14 rounded-md border border-volt/60 py-0.5 text-center font-display text-sm font-black uppercase text-volt">Won</span>;
  if (result === "lost") return <span className="w-14 rounded-md border border-loss/60 py-0.5 text-center font-display text-sm font-black uppercase text-loss">Lost</span>;
  if (result === "void") return <span className="w-14 rounded-md border border-line py-0.5 text-center font-display text-sm font-black uppercase text-mute">Push</span>;
  return <span className="w-14 text-center text-[11px] font-medium text-mute">live</span>;
}
