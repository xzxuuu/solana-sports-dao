/**
 * Loading placeholders shaped like the content they stand in for, so the page
 * doesn't jump when the real thing arrives. Hidden from assistive tech; the page
 * around them carries the "loading" message.
 */

function Bar({ className }: { className: string }) {
  return <span className={`block rounded-full bg-raised ${className}`} />;
}

/** One game on the board: its two sides and the market bar. */
export function GameSkeleton() {
  return (
    <div className="skeleton p-4 sm:p-5" aria-hidden>
      <div className="flex items-center justify-between gap-3">
        <Bar className="h-2.5 w-44 max-w-[60%]" />
        <Bar className="h-2.5 w-14" />
      </div>
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-2 sm:gap-3">
        <SideSkeleton />
        <div className="grid place-items-center">
          <Bar className="h-2 w-4" />
        </div>
        <SideSkeleton right />
      </div>
      <div className="mt-4 space-y-2">
        <Bar className="h-1.5 w-full" />
        <Bar className="h-1.5 w-full" />
      </div>
    </div>
  );
}

function SideSkeleton({ right = false }: { right?: boolean }) {
  return (
    <div className={`flex flex-col gap-3 rounded-xl border border-line/50 p-3 ${right ? "items-end" : "items-start"}`}>
      <span className="block h-12 w-12 rounded-xl bg-raised sm:h-16 sm:w-16 sm:rounded-2xl" />
      <Bar className="h-4 w-24 max-w-full" />
      <Bar className="h-2.5 w-20 max-w-full" />
    </div>
  );
}

/** One day on the results page: its header and the room's bet. */
export function RoundSkeleton() {
  return (
    <div className="skeleton p-5" aria-hidden>
      <div className="flex items-center gap-3">
        <span className="block h-9 w-12 rounded-lg bg-raised" />
        <div className="space-y-2">
          <Bar className="h-4 w-32" />
          <Bar className="h-2.5 w-24" />
        </div>
      </div>
      <div className="mt-5 space-y-3 rounded-2xl border border-line/50 p-4">
        <Bar className="h-4 w-40" />
        <Bar className="h-10 w-full rounded-xl" />
        <Bar className="h-10 w-full rounded-xl" />
      </div>
    </div>
  );
}

/** A plain panel placeholder, for a card whose content has no fixed shape yet. */
export function PanelSkeleton({ height = "h-40" }: { height?: string }) {
  return <div className={`skeleton ${height}`} aria-hidden />;
}
