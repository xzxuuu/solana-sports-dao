"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { PublicKey } from "@solana/web3.js";
import { cleanNickname, nameMessage, type ClaimView, type MeView, type TreasuryView } from "@dao-bet/shared";
import { burst } from "../../components/Confetti";
import { CountUp } from "../../components/CountUp";
import { Icon } from "../../components/Icon";
import { MyPicks } from "../../components/MyPicks";
import { PageHeader } from "../../components/PageHeader";
import { PanelSkeleton } from "../../components/Skeleton";
import { TreasuryPanel } from "../../components/Treasury";
import { associatedTokenAddress, claimAll, hexToBytes, useDaoProgram } from "../../lib/anchor";
import { api } from "../../lib/api";
import { LIVE, money, signed, usdc } from "../../lib/format";
import { useTick } from "../../lib/useTick";
import { readAuth, signText, useVoter } from "../../lib/voter";

const GOVERNANCE_MINT = process.env.NEXT_PUBLIC_GOVERNANCE_MINT ?? "";
const USDC_MINT = process.env.NEXT_PUBLIC_USDC_MINT ?? "";

export default function WinningsPage() {
  const { voter } = useVoter();
  const { signMessage } = useWallet();
  const [me, setMe] = useState<MeView | null>(null);
  const [treasury, setTreasury] = useState<TreasuryView | null>(null);
  const [error, setError] = useState("");

  // Days settle while the page is open, so the figures are read again on a timer.
  const tick = useTick(30_000);

  useEffect(() => {
    api.treasury().then(setTreasury).catch(() => setTreasury(null));
  }, [tick]);

  // Asked once: a declined read still shows the public parts (name, score); only open picks stay hidden.
  const [auth, setAuth] = useState<Awaited<ReturnType<typeof readAuth>>>(undefined);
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
    if (!voter) {
      setMe(null);
      return;
    }
    let current = true;
    api
      .me(voter, auth)
      .then((next) => current && setMe(next))
      .catch((err: unknown) => current && setError(err instanceof Error ? err.message : "Your season didn't load."));
    return () => {
      current = false;
    };
  }, [voter, auth, tick]);

  const picks = me?.rounds.flatMap((round) => round.picks ?? []) ?? [];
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

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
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
              Scored at the odds when picks lock.{" "}
              <Link href="/docs#payouts" className="underline decoration-line underline-offset-4 hover:text-ink">
                How scoring works
              </Link>
            </p>
          </section>

          <section>
            <h2 className="mb-4 font-display text-xl font-black uppercase tracking-wide text-mute">Your cards</h2>
            {me ? <MyPicks rounds={me.rounds} openHidden={me.openDayHidden} /> : <PanelSkeleton />}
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
  const { voter, isWallet } = useVoter();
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
      let signed: { signedAt: string; signature: string; site: string } | undefined;
      if (isWallet) {
        const signedAt = new Date().toISOString();
        const site = window.location.host;
        signed = { signedAt, signature: await signText(signMessage, nameMessage({ name, signedAt, site })), site };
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

  const [claimError, setClaimError] = useState("");

  const wallet = publicKey ? publicKey.toBase58() : null;
  const walletRef = useRef(wallet);
  walletRef.current = wallet;
  const tick = useTick(30_000);

  // A wallet switch can leave an older request in flight; its answer must not land on the new wallet.
  useEffect(() => {
    let current = true;
    // Another wallet's claims are dropped straight away: a click before the new answer lands must not spend them.
    setClaim((previous) => (previous && previous.wallet === wallet ? previous : null));
    setClaimError("");
    api
      .claim(wallet ?? undefined)
      .then((next) => current && setClaim(next))
      .catch(() => {
        if (!current) return;
        setClaim(null);
        setClaimError("Couldn't load your winnings. Refresh the page to try again.");
      });
    return () => {
      current = false;
    };
  }, [wallet, tick]);

  useEffect(() => {
    let current = true;
    if (!publicKey || !GOVERNANCE_MINT) {
      setTokens(null);
      return;
    }
    connection
      .getTokenAccountBalance(associatedTokenAddress(new PublicKey(GOVERNANCE_MINT), publicKey))
      .then((balance) => current && setTokens(balance.value.uiAmountString ?? "0"))
      .catch(() => current && setTokens("0"));
    return () => {
      current = false;
    };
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
    const clicked = publicKey.toBase58();
    // Answers for a wallet that's no longer connected are dropped, so one wallet's claims never show as another's.
    const stillHere = () => walletRef.current === clicked;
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
      // A failed re-read must not turn the success message into an error, and must not leave collected days clickable.
      await api
        .claim(clicked)
        .then((next) => stillHere() && setClaim(next))
        .catch(() => stillHere() && setClaim(null));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "The claim didn't go through.");
      // Some rounds may have paid before the failure. Re-read what's still owed so a retry skips them.
      await api
        .claim(clicked)
        .then((next) => stillHere() && setClaim(next))
        .catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  const claimable = claim ? usdc(claim.claimableUsdc) : 0;
  const loaded = claim !== null || publicKey === null;

  return (
    <section className="panel overflow-hidden">
      <div className="border-b border-line p-6">
        <p className="eyebrow flex items-center gap-1.5 text-volt">
          <Icon name="coins" className="h-3.5 w-3.5" /> Collect
        </p>
        <p className="numeral mt-3 text-6xl leading-none">
          {loaded ? <CountUp value={claimable} format={(value) => money(value, { cents: true })} /> : claimError ? "—" : "…"}
        </p>
        <p className="mt-1 text-xs font-medium text-mute">{claimError || "ready for this wallet"}</p>
      </div>
      <div className="space-y-3 p-6 pt-4">
        {LIVE ? <Row label="Tokens held" value={publicKey ? (GOVERNANCE_MINT ? tokens ?? "…" : "Mint not set") : "Connect wallet"} /> : null}
        <Row label="Paid to holders, all time" value={claim ? money(usdc(claim.totalDistributedUsdc)) : "—"} />
        {!LIVE ? null : publicKey ? (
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
          Paid in USDC. Claims stack and never expire.{" "}
          <Link href="/docs#payouts" className="underline decoration-line underline-offset-4 hover:text-ink">
            How payouts work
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

