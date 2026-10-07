"use client";

import type { ProposalView } from "@dao-bet/shared";
import { SPORT_LABELS } from "@dao-bet/shared";

export function ProposalCard({
  proposal,
  totalVotes,
  busy,
  onVote,
}: {
  proposal: ProposalView;
  totalVotes: number;
  busy: boolean;
  onVote: (proposal: ProposalView) => void;
}) {
  const votes = Number(proposal.votes);
  const share = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
  return (
    <article className="flex flex-col gap-4 border border-line bg-panel p-4">
      <div className="flex items-center justify-between text-xs uppercase tracking-[0.16em] text-mute">
        <span>{SPORT_LABELS[proposal.sport]}</span>
        <a href={proposal.polymarketUrl} target="_blank" rel="noreferrer" className="hover:text-lime">
          Polymarket
        </a>
      </div>
      <h3 className="font-display text-3xl leading-none">{proposal.matchup}</h3>
      <p className="text-sm text-mute">{proposal.question}</p>
      <div className="grid grid-cols-2 gap-2">
        <Price label={proposal.outcomeLabel} price={proposal.yesPrice} selected />
        <Price label="No" price={proposal.noPrice} />
      </div>
      <div>
        <div className="mb-1 flex justify-between text-xs uppercase tracking-[0.14em] text-mute">
          <span>Vote weight</span>
          <span>{share}%</span>
        </div>
        <div className="h-2 bg-pitch">
          <div className="h-2 bg-lime" style={{ width: `${share}%` }} />
        </div>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => onVote(proposal)}
        className="mt-auto border border-lime px-3 py-2 font-display tracking-[0.14em] text-lime hover:bg-lime hover:text-pitch disabled:opacity-50"
      >
        {busy ? "Submitting" : `Vote ${proposal.outcomeLabel}`}
      </button>
    </article>
  );
}

function Price({ label, price, selected }: { label: string; price: number; selected?: boolean }) {
  return (
    <div className={`border px-3 py-2 ${selected ? "border-lime/70" : "border-line"}`}>
      <div className="text-xs uppercase tracking-[0.14em] text-mute">{label}</div>
      <div className="font-display text-2xl tabular-nums">{Math.round(price * 100)}¢</div>
    </div>
  );
}
