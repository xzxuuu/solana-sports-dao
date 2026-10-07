"use client";

export type RingSlice = { key: string; value: number; color: string; label: string };

/** Donut of your 100 points, one slice per pick in the team's color. */
export function PointsRing({ slices, size = 168, children }: { slices: RingSlice[]; size?: number; children?: React.ReactNode }) {
  const stroke = size * 0.1;
  const radius = (size - stroke) / 2 - 2;
  const circumference = 2 * Math.PI * radius;
  const gap = slices.length > 1 ? 3 : 0;
  let offset = 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="-rotate-90" width={size} height={size} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgb(var(--raised))" strokeWidth={stroke} />
        {slices.map((slice) => {
          const length = (Math.min(100, slice.value) / 100) * circumference;
          const dash = Math.max(0, length - gap);
          const circle = (
            <circle
              key={slice.key}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={slice.color}
              strokeWidth={stroke}
              strokeLinecap="butt"
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-offset}
              style={{ transition: "stroke-dasharray 0.45s cubic-bezier(.2,.8,.2,1), stroke-dashoffset 0.45s cubic-bezier(.2,.8,.2,1)" }}
            >
              <title>{`${slice.label}: ${slice.value}`}</title>
            </circle>
          );
          offset += length;
          return circle;
        })}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}
