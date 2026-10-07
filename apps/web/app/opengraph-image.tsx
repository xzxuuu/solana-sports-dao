import { ImageResponse } from "next/og";
import { BRAND } from "../lib/brand";

export const alt = `${BRAND.name}: ${BRAND.tagline}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The display face as TTF (Satori can't read woff2). Falls back to the default font when offline. */
async function displayFont(): Promise<ArrayBuffer | null> {
  try {
    const css = await (await fetch("https://fonts.googleapis.com/css2?family=Big+Shoulders:wght@900")).text();
    const url = /src: url\((.+?)\) format\('(?:truetype|opentype)'\)/.exec(css)?.[1];
    return url ? await (await fetch(url)).arrayBuffer() : null;
  } catch {
    return null;
  }
}

export default async function OpengraphImage() {
  const font = await displayFont();
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          backgroundColor: "#06070c",
          backgroundImage: "radial-gradient(circle at 85% 10%, #1f2a10, transparent 50%)",
          color: "#eef1ff",
          fontFamily: font ? "Big Shoulders" : "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <div style={{ width: 76, height: 76, borderRadius: 20, background: "#c8ff2e", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width="56" height="56" viewBox="0 0 32 32">
              <path d="M10.2 14.5V10.4a5.8 5.8 0 0 1 11.6 0v4.1" fill="none" stroke="#06070c" strokeWidth="3.6" strokeLinecap="round" />
              <path d="M8.6 13.2h14.8l4.1 4.1v7.8l-4.1 4.1H8.6l-4.1-4.1v-7.8z" fill="#06070c" stroke="#06070c" strokeWidth="1.4" strokeLinejoin="round" />
              <path d="M10.6 21.3l3.7 3.6 7.2-7.4" fill="none" stroke="#c8ff2e" strokeWidth="3.1" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div style={{ display: "flex", fontSize: 60, fontWeight: 900, letterSpacing: 2, textTransform: "uppercase" }}>
            Lock<span style={{ color: "#c8ff2e" }}>room</span>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 150, fontWeight: 900, lineHeight: 0.86, textTransform: "uppercase" }}>
          <div>Only the locks</div>
          <div style={{ color: "#c8ff2e" }}>get bet.</div>
        </div>
        <div style={{ display: "flex", fontSize: 32, color: "#8b91aa", letterSpacing: 1, textTransform: "uppercase" }}>
          {`${BRAND.ticker} · 100 points a day · real games on Polymarket`}
        </div>
      </div>
    ),
    { ...size, fonts: font ? [{ name: "Big Shoulders", data: font, weight: 900, style: "normal" }] : [] },
  );
}
