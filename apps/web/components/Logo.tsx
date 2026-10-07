import Link from "next/link";
import { BRAND } from "../lib/brand";
import { LockMark } from "./LockMark";

export function Logo() {
  return (
    <Link href="/" className="group flex items-center gap-2.5" aria-label={`${BRAND.name} home`}>
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-volt text-night transition group-hover:-rotate-6">
        <LockMark className="h-5 w-5" />
      </span>
      <span className="hidden font-display text-[26px] font-black uppercase leading-none tracking-wide min-[400px]:inline">
        Lock<span className="text-volt">room</span>
      </span>
    </Link>
  );
}
