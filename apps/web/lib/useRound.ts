"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { RoundView } from "@dao-bet/shared";
import { api } from "./api";
import { syncServerTime } from "./clock";

type State = { round: RoundView | null; loaded: boolean; error: string | null };

let state: State = { round: null, loaded: false, error: null };
const listeners = new Set<() => void>();
let inflight: Promise<void> | null = null;
let subscribers = 0;
let timer: number | null = null;

function emit(next: Partial<State>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

function refresh(): Promise<void> {
  inflight ??= api
    .currentRound()
    .then((round) => {
      syncServerTime(round?.serverTime);
      emit({ round, loaded: true, error: null });
    })
    .catch((error: unknown) => emit({ loaded: true, error: error instanceof Error ? error.message : "Couldn't load today's games." }))
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/**
 * Today's round, shared by every component on the page and refreshed every
 * 15 seconds while anything is watching, so crowd numbers stay live.
 */
export function useCurrentRound() {
  const snapshot = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );

  useEffect(() => {
    subscribers += 1;
    if (!state.loaded) void refresh();
    if (timer === null) timer = window.setInterval(() => void refresh(), 15_000);
    return () => {
      subscribers -= 1;
      if (subscribers === 0 && timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };
  }, []);

  const setRound = useCallback((round: RoundView | null) => emit({ round, loaded: true, error: null }), []);
  return { ...snapshot, refresh, setRound };
}
