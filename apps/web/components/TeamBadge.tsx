"use client";

import { useState } from "react";

const SIZES = {
  sm: "h-8 w-8 rounded-lg text-xs",
  md: "h-12 w-12 rounded-xl text-sm",
  lg: "h-12 w-12 rounded-xl text-sm sm:h-16 sm:w-16 sm:rounded-2xl sm:text-base",
};

/**
 * Team logo on a glow of the team's color. The abbreviation shows until the logo
 * has loaded (and stays if it never does), so a slow logo never leaves an empty tile.
 */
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
  const [loaded, setLoaded] = useState(false);
  const tint = color ?? "#8b91aa";
  const showLogo = logo !== null && !broken;
  return (
    <span
      className={`relative grid shrink-0 place-items-center overflow-hidden ${SIZES[size]}`}
      style={{
        background: `${tint}1f`,
        boxShadow: `inset 0 0 0 1px ${tint}59`,
      }}
    >
      {!showLogo || !loaded ? (
        <span className={`font-display font-black uppercase text-ink ${abbr.length > 4 ? "text-[11px] tracking-normal" : "tracking-wide"}`}>{abbr}</span>
      ) : null}
      {showLogo ? (
        // Logos come from ESPN's CDN (or Polymarket's); a plain img avoids remote-image config.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logo}
          alt=""
          // The thin light edge keeps a dark crest readable on the dark tile.
          style={{ filter: "drop-shadow(0 0 1px rgb(255 255 255 / 0.6))" }}
          className={`absolute inset-0 m-auto h-[72%] w-[72%] object-contain transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"}`}
          onLoad={() => setLoaded(true)}
          onError={() => setBroken(true)}
          // A logo cached before this mounted never fires onLoad, so check whether it's already here.
          ref={(node) => {
            if (node && node.complete && node.naturalWidth > 0) setLoaded(true);
          }}
          loading="lazy"
        />
      ) : null}
    </span>
  );
}
