/**
 * The Lockroom mark: a padlock with a number-plate body and a checkmark for a
 * keyhole, because a "lock" is a sure thing. Body and shackle take
 * `currentColor`; the check takes `--mark-cut`. The shackle carries
 * `mark-shackle` so a parent can make it click on hover.
 */
export function LockMark({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <path className="mark-shackle" d="M10.2 14.5V10.4a5.8 5.8 0 0 1 11.6 0v4.1" fill="none" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" />
      <path d="M8.6 13.2h14.8l4.1 4.1v7.8l-4.1 4.1H8.6l-4.1-4.1v-7.8z" fill="currentColor" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M10.6 21.3l3.7 3.6 7.2-7.4" fill="none" strokeWidth="3.1" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--mark-cut, rgb(var(--volt)))" }} />
    </svg>
  );
}
