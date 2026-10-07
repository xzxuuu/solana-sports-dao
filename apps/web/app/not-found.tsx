import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-24 text-center">
      <p className="numeral text-[140px] leading-none text-volt">404</p>
      <h1 className="mt-2 font-display text-5xl font-black uppercase leading-[0.9]">Out of bounds.</h1>
      <p className="mt-4 text-mute">That page isn&apos;t on the slate.</p>
      <Link href="/board" className="btn-volt mt-8">
        Back to today&apos;s games
      </Link>
    </div>
  );
}
