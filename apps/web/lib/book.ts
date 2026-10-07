import type { Allocations, ProposalView, RoundView } from "@dao-bet/shared";

export function totalPoints(allocations: Allocations): number {
  return Object.values(allocations).reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
}

/**
 * The crowd as it would look with your unsaved picks swapped in for your saved
 * ones. Lets the board show the group ticket reacting while you move points.
 * Every card counts by its weight (snapshot balance live, 1 in practice), so
 * yours moves the crowd by `weight` out of the round's total weight.
 */
export function projectCrowd(round: RoundView, saved: Allocations, mine: Allocations, weight = 1): ProposalView[] {
  const hadSaved = totalPoints(saved) > 0;
  const hasMine = totalPoints(mine) > 0;
  const before = round.crowdWeight;
  const after = before + (!hadSaved && hasMine ? weight : 0) - (hadSaved && !hasMine ? weight : 0);
  if (after <= 0) return round.proposals.map((proposal) => ({ ...proposal, crowd: 0 }));
  return round.proposals.map((proposal) => {
    const key = String(proposal.index);
    const points = proposal.crowd * before - (saved[key] ?? 0) * weight + (mine[key] ?? 0) * weight;
    return { ...proposal, crowd: Math.max(0, points / after) };
  });
}

export function sameAllocations(a: Allocations, b: Allocations): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) if ((a[key] ?? 0) !== (b[key] ?? 0)) return false;
  return true;
}
