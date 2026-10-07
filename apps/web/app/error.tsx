"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-24 text-center">
      <p className="eyebrow text-flare">Flag on the play</p>
      <h1 className="mt-3 font-display text-6xl font-black uppercase leading-[0.85]">Something broke.</h1>
      <p className="mt-4 text-mute">The page hit an error. Your saved picks are safe on the server.</p>
      <div className="mt-8 flex gap-3">
        <button type="button" onClick={reset} className="btn-volt">
          Try again
        </button>
        <Link href="/" className="btn-ghost">
          Home
        </Link>
      </div>
    </div>
  );
}
