/** The padlock mark. Inherits color from `currentColor`; the keyhole takes `--mark-cut`. */
export function LockMark({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d="M7.5 10.5V7.8a4.5 4.5 0 0 1 9 0v2.7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      <rect x="4.5" y="10" width="15" height="11.5" rx="3" fill="currentColor" />
      <circle cx="12" cy="15.2" r="1.7" style={{ fill: "var(--mark-cut, rgb(var(--volt)))" }} />
      <rect x="11.15" y="15.6" width="1.7" height="3.1" rx="0.85" style={{ fill: "var(--mark-cut, rgb(var(--volt)))" }} />
    </svg>
  );
}
