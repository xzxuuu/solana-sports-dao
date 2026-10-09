"use client";

import { useEffect, useState } from "react";

/** A counter that advances every `everyMs` while the page is open, so its data can be read again. */
export function useTick(everyMs: number): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setCount((value) => value + 1), everyMs);
    return () => window.clearInterval(timer);
  }, [everyMs]);
  return count;
}
