"use client";

import { useEffect, useMemo, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { SPORT_LABELS, type ProposalView, type RoundView, type SportCategory } from "@dao-bet/shared";
import { CategoryBar } from "../components/CategoryBar";
import { Countdown } from "../components/Countdown";
import { ProposalCard } from "../components/ProposalCard";
import { getCurrentRound, getVoteProof, lamportsToSol } from "../lib/api";
import { castVote, useDaoProgram } from "../lib/anchor";

export default function VotePage() {
  const { publicKey } = useWallet();
  const loadProgram = useDaoProgram();
  const [sport, setSport] = useState<SportCategory>("nfl");
  const [round, setRound] = useState<RoundView | null>(null);
  const [message, setMessage] = useState("");
  const [busyIndex, setBusyIndex] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    getCurrentRound()
      .then(setRound)
      .catch(() => setError("The market board is offline. Start the backend to load today's slate."));
  }, []);

  const visible = useMemo(
    () => round?.proposals.filter((proposal) => proposal.sport === sport) ?? [],
    [round, sport],
  );
  const totalVotes = round?.proposals.reduce((sum, proposal) => sum + Number(proposal.votes), 0) ?? 0;

  async function onVote(proposal: ProposalView) {
    setMessage("");
    if (!publicKey || !loadProgram) {
      setMessage("Connect Phantom or Solflare to cast this vote.");
      return;
    }
    if (!round) return;
    setBusyIndex(proposal.index);
    try {
      const proof = await getVoteProof(publicKey.toBase58(), round.roundId);
      const program = await loadProgram();
      const signature = await castVote({
        program,
        voter: publicKey,
        roundId: round.roundId,
        proposalIndex: proposal.index,
        weight: proof.weight,
        proof: proof.proof,
      });
      setMessage(`Vote sent: ${signature}`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Vote failed");
    } finally {
      setBusyIndex(null);
    }
  }

  return (
    <div className="space-y-6">
      <section className="grid gap-3 border border-line bg-panel/70 p-4 sm:grid-cols-3">
        <Stat label="Treasury" value={round ? `${lamportsToSol(round.treasuryLamports)} SOL` : "—"} />
        <Stat label="Today's fees" value={round ? `${lamportsToSol(round.dailyFeeLamports)} SOL` : "—"} />
        <div>
          <div className="text-xs uppercase tracking-[0.16em] text-mute">Voting closes</div>
          {round ? <Countdown endTs={round.endTs} /> : <div className="font-display text-4xl">—</div>}
        </div>
      </section>
      <CategoryBar value={sport} onChange={setSport} />
      {error ? <p className="text-ember">{error}</p> : null}
      {message ? <p className="border border-line bg-pitch px-3 py-2 text-sm">{message}</p> : null}
      {round && visible.length === 0 ? (
        <div className="border border-dashed border-line px-4 py-10 text-center">
          <p className="font-display text-3xl">No {SPORT_LABELS[sport]} slate today</p>
          <p className="mt-2 text-mute">This round has no {SPORT_LABELS[sport]} moneyline.</p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visible.map((proposal) => (
            <ProposalCard
              key={proposal.index}
              proposal={proposal}
              totalVotes={totalVotes}
              busy={busyIndex === proposal.index}
              onVote={onVote}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-[0.16em] text-mute">{label}</div>
      <div className="font-display text-4xl">{value}</div>
    </div>
  );
}
