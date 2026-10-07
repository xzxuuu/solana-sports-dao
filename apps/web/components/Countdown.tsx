"use client";

import { useEffect, useState } from "react";

export function Countdown({ endTs }: { endTs: string }) {
  const [label, setLabel] = useState("00:00:00");

  useEffect(() => {
    const tick = () => {
      const remaining = Math.max(0, new Date(endTs).getTime() - Date.now());
      const hours = Math.floor(remaining / 3_600_000);
      const minutes = Math.floor((remaining % 3_600_000) / 60_000);
      const seconds = Math.floor((remaining % 60_000) / 1000);
      setLabel(
        [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":"),
      );
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [endTs]);

  return <span className="font-display text-4xl tabular-nums tracking-wider">{label}</span>;
}
