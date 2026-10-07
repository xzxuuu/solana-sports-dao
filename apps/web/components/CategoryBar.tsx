"use client";

import { SPORT_CATEGORIES, SPORT_LABELS, type SportCategory } from "@dao-bet/shared";

export function CategoryBar({
  value,
  onChange,
}: {
  value: SportCategory;
  onChange: (sport: SportCategory) => void;
}) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {SPORT_CATEGORIES.map((sport) => {
        const selected = sport === value;
        return (
          <button
            key={sport}
            type="button"
            onClick={() => onChange(sport)}
            className={`border px-3 py-3 font-display text-lg tracking-[0.16em] ${
              selected
                ? "border-lime bg-lime text-pitch"
                : "border-line bg-panel text-bone hover:border-lime/60"
            }`}
          >
            {SPORT_LABELS[sport]}
          </button>
        );
      })}
    </div>
  );
}
