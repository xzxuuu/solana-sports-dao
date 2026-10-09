"use client";

import { CONVICTION_FLOOR, MAX_FILLED_LINES, ROOM_OPENS_AT_PICKERS, buildBook, type BetView, type ProposalView, type RoundView } from "@dao-bet/shared";
import { readable } from "../lib/color";
import { serverNow } from "../lib/clock";
import { money, openPotUsd, sol, usdc } from "../lib/format";
import { Icon } from "./Icon";
import { TeamBadge } from "./TeamBadge";

type Line = {
  proposal: ProposalView;
  crowd: number;
  share: number;
  stakeUsd: number;
  winUsd: number;
  status: BetView["status"] | "preview";
  payoutUsd: number;
  /** Bought on the market yet. Lines are bought shortly before their own game. */
  filled: boolean;
};

/**
 * The group's betting slip. Before the close it previews what `buildBook`
 * would bet right now; after the close it shows the placed lines and results.
 */
export function Ticket({
  round,
  proposals,
  title = "The room's bet",
  compact = false,
}: {
  round: RoundView;
  /** Proposals to grade (pass the projected crowd on the board). */
  proposals?: ProposalView[];
  title?: string;
  compact?: boolean;
}) {
  const source = proposals ?? round.proposals;
  const byIndex = new Map(source.map((proposal) => [proposal.index, proposal]));
  // The close books only games that haven't started, so the preview counts only those too.
  const ahead = source.filter((proposal) => new Date(proposal.gameStart).getTime() > serverNow());
  const placed = round.bets.length > 0;
  // Until the room is shown, a preview would be built from one person's card, so none is drawn.
  const hidden = !placed && !round.roomShown;
  const potUsd = placed ? usdc(round.stakeUsdc) : openPotUsd(round);

  const lines: Line[] = hidden
    ? []
    : placed
    ? round.bets.flatMap((bet) => {
        const proposal = byIndex.get(bet.index);
        if (!proposal) return [];
        const stakeUsd = usdc(bet.stakeUsdc);
        return [{ proposal, crowd: bet.crowd, share: bet.stakeShare, stakeUsd, winUsd: stakeUsd / bet.entryPrice, status: bet.status, payoutUsd: usdc(bet.payoutUsdc), filled: bet.filled }];
      })
    : buildBook(ahead).flatMap((line) => {
        const proposal = byIndex.get(line.index);
        if (!proposal) return [];
        const stakeUsd = potUsd * line.stakeShare;
        return [{ proposal, crowd: line.crowd, share: line.stakeShare, stakeUsd, winUsd: stakeUsd / proposal.price, status: "preview" as const, payoutUsd: 0, filled: false }];
      });

  const near = placed || hidden
    ? []
    : ahead
        .filter((proposal) => proposal.crowd > 0 && !lines.some((line) => line.proposal.index === proposal.index))
        .sort((a, b) => b.crowd - a.crowd)
        .slice(0, 3);
  const maxWin = lines.reduce((sum, line) => sum + line.winUsd, 0);
  const paid = lines.reduce((sum, line) => sum + line.payoutUsd, 0);
  const settled = placed && lines.every((line) => line.status !== "pending");

  return (
    <div className="relative">
      <div className="relative overflow-hidden rounded-t-2xl border border-b-0 border-line bg-surface p-5">
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow flex items-center gap-1.5 text-volt">
              <Icon name="ticket" className="h-3.5 w-3.5" /> {title}
            </p>
            <p className="mt-1 font-display text-3xl font-black uppercase leading-none">
              {placed ? (settled ? "Final" : "Bets are in") : lines.length > 0 ? "If it locked now" : "Nothing yet"}
            </p>
          </div>
          <div className="text-right">
            <p className="eyebrow">Day</p>
            <p className="numeral text-3xl leading-none text-mute">#{round.roundId}</p>
          </div>
        </div>

        {hidden ? (
          <p className="relative mt-5 text-sm leading-relaxed text-mute">The room&apos;s bet appears once {ROOM_OPENS_AT_PICKERS} people have picked. Your picks count either way.</p>
        ) : lines.length === 0 ? (
          <p className="relative mt-5 text-sm leading-relaxed text-mute">No team has {CONVICTION_FLOOR}% of the room&apos;s points yet.</p>
        ) : (
          <ul className="relative mt-5 space-y-4">
            {lines.map((line, position) => (
              <li key={line.proposal.index} className="animate-rise" style={{ animationDelay: `${position * 70}ms` }}>
                <div className="flex items-center gap-3">
                  <TeamBadge logo={line.proposal.teamLogo} abbr={line.proposal.teamAbbr} color={line.proposal.teamColor} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-xl font-black uppercase leading-none">
                      {line.proposal.team}
                      <span className="ml-1.5 font-sans text-xs font-medium normal-case text-mute">over {line.proposal.opponent}</span>
                    </p>
                    <p className="mt-1 text-xs tabular-nums text-mute">
                      room <span className="text-flare">{line.crowd.toFixed(0)}%</span> · {Math.round(line.share * 100)}% of the pot
                    </p>
                  </div>
                  {line.status !== "preview" && line.status !== "pending" ? <Stamp status={line.status} /> : null}
                  <div className="text-right">
                    <p className={`numeral text-xl leading-none ${line.status === "lost" || line.status === "skipped" ? "text-mute line-through decoration-loss/70" : ""}`}>{money(line.stakeUsd, { cents: false })}</p>
                    <p className="mt-1 text-xs tabular-nums text-volt">
                      {line.status === "lost" ? (
                        <span className="text-loss">lost</span>
                      ) : line.status === "skipped" ? (
                        <span className="text-mute">refunded</span>
                      ) : line.status === "won" || line.status === "void" ? (
                        `paid ${money(line.payoutUsd, { cents: false })}`
                      ) : line.status === "pending" && !line.filled ? (
                        <span className="text-mute">buys at kickoff</span>
                      ) : (
                        `wins ${money(line.winUsd, { cents: false })}`
                      )}
                    </p>
                  </div>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-night/80">
                  <div
                    className="h-full rounded-full transition-[width] duration-500"
                    style={{ width: `${line.share * 100}%`, background: readable(line.proposal.teamColor) }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}

        {!compact && near.length > 0 ? (
          <div className="relative mt-5 rounded-2xl border border-dashed border-line p-3">
            <p className="eyebrow mb-2">Just missed</p>
            <ul className="space-y-1.5 text-sm">
              {near.map((proposal) => (
                <li key={proposal.index} className="flex justify-between gap-2 text-mute">
                  <span className="truncate">{proposal.team}</span>
                  <span className="shrink-0 text-xs tabular-nums">{bubbleReason(proposal, source, lines.length)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <div className="perforation bg-surface" />
      <div className="flex items-center justify-between rounded-b-2xl border border-t-0 border-line bg-surface px-5 pb-5 pt-2">
        <div>
          <p className="eyebrow">{placed ? "Staked" : "On the line"}</p>
          <p className="numeral text-2xl">{potUsd > 0 ? money(potUsd, { cents: false }) : `${sol(round.dailyFeeLamports).toFixed(2)} SOL`}</p>
        </div>
        <div className="text-right">
          <p className="eyebrow">{settled ? "Paid back" : "If every bet wins"}</p>
          <p className={`numeral text-2xl ${settled ? (paid >= potUsd ? "text-volt" : "text-loss") : "text-volt"}`}>{money(settled ? paid : maxWin, { cents: false })}</p>
        </div>
      </div>
    </div>
  );
}

function bubbleReason(proposal: ProposalView, all: ProposalView[], filled: number): string {
  const rival = all.find((item) => item.game === proposal.game && item.index !== proposal.index);
  if (rival && rival.crowd > proposal.crowd) return "room picked the other side";
  if (rival && rival.crowd === proposal.crowd) return "room split evenly";
  if (proposal.crowd < CONVICTION_FLOOR) return `${proposal.crowd.toFixed(0)}% · needs ${CONVICTION_FLOOR}%`;
  if (filled >= MAX_FILLED_LINES) return `${proposal.crowd.toFixed(0)}% · top ${MAX_FILLED_LINES} only`;
  return `${proposal.crowd.toFixed(0)}%`;
}

function Stamp({ status }: { status: "won" | "lost" | "void" | "skipped" }) {
  const styles = {
    won: "border-volt text-volt",
    lost: "border-loss text-loss",
    void: "border-mute text-mute",
    skipped: "border-mute text-mute",
  };
  const label = { won: "Won", lost: "Lost", void: "Push", skipped: "Sat out" };
  return (
    <span className={`pointer-events-none shrink-0 animate-stamp rounded-md border-2 px-1.5 py-0.5 font-display text-sm font-black uppercase tracking-widest ${styles[status]}`}>
      {label[status]}
    </span>
  );
}
