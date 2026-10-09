"use client";

import { useEffect, useState } from "react";
import type { CardView, RoundView } from "@dao-bet/shared";
import { api } from "../lib/api";
import { Icon } from "./Icon";

/**
 * Every card filed for a locked day, each with its picks, so anyone can see
 * what the room backed. The server publishes them with their signatures.
 */
export function CardList({ round }: { round: RoundView }) {
  const [open, setOpen] = useState(false);
  const [cards, setCards] = useState<CardView[] | null>(null);
  const [error, setError] = useState("");
  const teams = new Map(round.proposals.map((proposal) => [proposal.index, proposal.team]));

  useEffect(() => {
    if (!open || cards !== null) return;
    let live = true;
    api
      .cards(round.roundId)
      .then((view) => live && setCards(view.cards))
      .catch((err: unknown) => live && setError(err instanceof Error ? err.message : "The cards didn't load."));
    return () => {
      live = false;
    };
  }, [open, cards, round.roundId]);

  if (round.status === "open" || round.voters === 0) return null;

  return (
    <div className="border-t border-line/40">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-5 py-3 text-xs font-medium text-mute hover:text-ink"
      >
        Every card · {round.voters} {round.voters === 1 ? "picker" : "pickers"}
        <Icon name={open ? "minus" : "plus"} className="h-4 w-4" />
      </button>
      {open ? (
        error ? (
          <p className="px-5 pb-4 text-xs text-loss">{error}</p>
        ) : cards === null ? (
          <div className="mx-5 mb-4 h-16 animate-pulse rounded-xl bg-raised/40" />
        ) : (
          <ul className="divide-y divide-line/40 border-t border-line/40">
            {cards.map((card) => (
              <li key={card.voter} className="px-5 py-3">
                <p className="truncate text-sm font-semibold">{card.name}</p>
                <p className="mt-0.5 text-xs tabular-nums text-mute">
                  {Object.entries(card.allocations)
                    .sort((a, b) => b[1] - a[1])
                    .map(([index, percent]) => `${percent} ${teams.get(Number(index)) ?? "?"}`)
                    .join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}
