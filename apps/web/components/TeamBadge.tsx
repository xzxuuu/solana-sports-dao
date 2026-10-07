"use client";

import { useState } from "react";

const SIZES = {
  sm: "h-8 w-8 rounded-lg text-[11px]",
  md: "h-12 w-12 rounded-xl text-sm",
  lg: "h-16 w-16 rounded-2xl text-base",
};

/** Team logo on a glow of the team's color. Falls back to the abbreviation. */
export function TeamBadge({
  logo,
  abbr,
  color,
  size = "md",
}: {
  logo: string | null;
  abbr: string;
  color: string | null;
  size?: keyof typeof SIZES;
}) {
  const [broken, setBroken] = useState(false);
  const tint = color ?? "#8b91aa";
  return (
    <span
      className={`relative grid shrink-0 place-items-center overflow-hidden ${SIZES[size]}`}
      style={{
        background: `${tint}1f`,
        boxShadow: `inset 0 0 0 1px ${tint}59`,
      }}
    >
      {logo && !broken ? (
        // Logos come from ESPN's CDN (or Polymarket's); a plain img avoids remote-image config.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logo}
          alt=""
          className="h-[72%] w-[72%] object-contain"
          onError={() => setBroken(true)}
          loading="lazy"
        />
      ) : (
        <span className="font-display font-black uppercase tracking-wide text-ink">{abbr}</span>
      )}
    </span>
  );
}
