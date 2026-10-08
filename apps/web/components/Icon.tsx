const paths = {
  bolt: "M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2Z",
  trophy: "M8 21h8m-4-4v4m-5-17h10v5a5 5 0 0 1-10 0V4Zm10 2h2.5a1.5 1.5 0 0 1 0 3H17M7 6H4.5a1.5 1.5 0 0 0 0 3H7",
  ticket: "M3 8a2 2 0 0 0 0 4v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4a2 2 0 0 1 0-4V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v2Zm11-4v16",
  clock: "M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  check: "m5 12.5 4.5 4.5L19 7",
  x: "M6 6l12 12M18 6 6 18",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  chart: "M3 20h18M5 16l4-5 4 3 6-8",
  chevron: "m6 9 6 6 6-6",
  external: "M14 4h6v6m0-6-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  users: "M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1m20 0v-1a4 4 0 0 0-3-3.87M15 3.13a4 4 0 0 1 0 7.75M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  pencil: "M4 20h4L19 9l-4-4L4 16v4Zm9-13 4 4",
  coins: "M9 14c3.87 0 7-1.34 7-3s-3.13-3-7-3-7 1.34-7 3 3.13 3 7 3Zm-7-3v4c0 1.66 3.13 3 7 3s7-1.34 7-3v-4m-9.5-5.6C7.3 4.6 9 4 11 4c3.87 0 7 1.34 7 3m0 0v4c0 .9-.9 1.7-2.4 2.3M18 7v.5",
  spark: "M12 3v4m0 10v4M3 12h4m10 0h4M5.6 5.6l2.8 2.8m7.2 7.2 2.8 2.8m0-12.8-2.8 2.8m-7.2 7.2-2.8 2.8",
  shield: "M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3Z",
  flame: "M12 22c4 0 7-2.7 7-6.5 0-3.3-2.3-5.6-4-7.5-.4 2-1.6 3.3-3 3.8C12.5 8.5 11 5 8 2c.3 3.5-3 6.2-3 10.5C5 18.6 8 22 12 22Z",
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, className = "h-4 w-4", strokeWidth = 2 }: { name: IconName; className?: string; strokeWidth?: number }) {
  const filled = name === "bolt";
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill={filled ? "currentColor" : "none"}
      stroke={filled ? "none" : "currentColor"}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={paths[name]} />
    </svg>
  );
}
