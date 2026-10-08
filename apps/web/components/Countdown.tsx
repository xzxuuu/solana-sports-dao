"use client";

import { useEffect, useState } from "react";
import { serverNow } from "../lib/clock";

export function useCountdown(endTs: string | null): { ms: number; parts: [string, string, string] } {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    const id = window.setInterval(() => setNow(serverNow()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const ms = endTs ? Math.max(0, new Date(endTs).getTime() - now) : 0;
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  return { ms, parts: [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")) as [string, string, string] };
}

/** Stadium-scoreboard countdown: three lit tiles. */
export function Scoreboard({ endTs, size = "lg" }: { endTs: string | null; size?: "sm" | "lg" }) {
  const { ms, parts } = useCountdown(endTs);
  const urgent = endTs !== null && ms < 3_600_000;
  const tile =
    size === "lg"
      ? "min-w-[3.1rem] px-2 py-1 text-4xl sm:text-5xl"
      : "min-w-[2rem] px-1.5 py-0.5 text-xl";
  return (
    <span className="inline-flex items-center gap-1" role="timer" aria-label={`${parts[0]} hours ${parts[1]} minutes ${parts[2]} seconds left`}>
      {parts.map((part, index) => (
        <span key={index} className="inline-flex items-center gap-1">
          {index > 0 ? <span className={`numeral ${size === "lg" ? "text-3xl" : "text-lg"} animate-blink text-mute`}>:</span> : null}
          <span
            className={`numeral rounded-lg border bg-night/80 text-center leading-none shadow-[inset_0_-8px_16px_rgba(0,0,0,0.45)] ${tile} ${
              urgent ? "border-flare/50 text-flare" : "border-line text-volt"
            }`}
            style={{ textShadow: urgent ? "0 0 18px rgb(var(--flare) / 0.6)" : "0 0 18px rgb(var(--volt) / 0.45)" }}
          >
            {part}
          </span>
        </span>
      ))}
    </span>
  );
}
