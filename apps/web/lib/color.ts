/**
 * A team color that reads on the night background. Dark brand colors (navy,
 * maroon) are mixed toward white just until they clear a minimum luminance;
 * colors that already read are left alone.
 */
export function readable(hex: string | null | undefined, fallback = "#c8ff2e", minLuminance = 0.28): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!match) return fallback;
  const value = Number.parseInt(match[1], 16);
  let rgb = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  for (let step = 0; step < 20 && luminance(rgb) < minLuminance; step += 1) {
    rgb = rgb.map((channel) => Math.round(channel + (255 - channel) * 0.12));
  }
  return `#${rgb.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
function luminance([r, g, b]: number[]): number {
  const linear = (channel: number) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
