"use client";

import { useEffect, useState } from "react";
import { SPORT_LABELS, type HistoryRow } from "@dao-bet/shared";
import { getHistory, lamportsToSol, usdcUnits } from "../../lib/api";

export default function HistoryPage() {
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    getHistory()
      .then(setRows)
      .catch(() => setError("History is unavailable until the backend is running."));
  }, []);

  return (
    <div className="space-y-4">
      <h1 className="font-display text-4xl tracking-wide">Past bets</h1>
      {error ? <p className="text-ember">{error}</p> : null}
      <div className="overflow-x-auto border border-line">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="bg-panel text-xs uppercase tracking-[0.14em] text-mute">
            <tr>
              <th className="px-3 py-3">Round</th>
              <th className="px-3 py-3">Sport</th>
              <th className="px-3 py-3">Market</th>
              <th className="px-3 py-3">Result</th>
              <th className="px-3 py-3">Stake</th>
              <th className="px-3 py-3">Payout</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.roundId}-${row.matchup}`} className="border-t border-line">
                <td className="px-3 py-3">{row.roundId}</td>
                <td className="px-3 py-3">{SPORT_LABELS[row.sport]}</td>
                <td className="px-3 py-3">
                  <a href={row.polymarketUrl} target="_blank" rel="noreferrer" className="hover:text-lime">
                    {row.matchup}
                  </a>
                  <div className="text-xs text-mute">{row.outcomeLabel}</div>
                </td>
                <td className={`px-3 py-3 uppercase ${row.result === "win" ? "text-lime" : row.result === "loss" ? "text-ember" : "text-mute"}`}>
                  {row.result}
                </td>
                <td className="px-3 py-3">{lamportsToSol(row.stakeLamports)} SOL</td>
                <td className="px-3 py-3">{usdcUnits(row.payoutUsdc)} USDC</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
