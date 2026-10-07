import Link from "next/link";
import { BRAND } from "../lib/brand";
import { LockMark } from "./LockMark";

export function Logo() {
  return (
    <Link href="/" className="group flex items-center gap-2.5" aria-label={`${BRAND.name} home`}>
      <span className="grid h-9 w-9 place-items-center rounded-[11px] bg-volt text-night shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)]">
        <LockMark className="h-[26px] w-[26px]" />
      </span>
      <span className="hidden font-display text-[26px] font-black uppercase leading-none tracking-wide min-[400px]:inline">
        Lock<span className="text-volt">room</span>
      </span>
    </Link>
  );
}
