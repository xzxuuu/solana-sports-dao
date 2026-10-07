/** A page's masthead: a plain title, one quiet line of context, and optional figures on the right. */
export function PageHeader({ title, children, figures }: { title: string; children?: React.ReactNode; figures?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6 border-b border-line pb-7 pt-10 sm:pt-14">
      <div className="animate-rise">
        <h1 className="font-display text-[52px] font-black uppercase leading-[0.9] sm:text-7xl">{title}</h1>
        {children ? <p className="mt-3 text-sm text-mute">{children}</p> : null}
      </div>
      {figures ? <dl className="grid animate-rise grid-flow-col gap-8 [animation-delay:80ms] sm:gap-12">{figures}</dl> : null}
    </header>
  );
}

/** One figure in a page header. */
export function Figure({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "volt" | "loss" | "flare" }) {
  const color = tone === "volt" ? "text-volt" : tone === "loss" ? "text-loss" : tone === "flare" ? "text-flare" : "";
  return (
    <div>
      <dt className="eyebrow">{label}</dt>
      <dd className={`numeral mt-1 text-3xl leading-none sm:text-4xl ${color}`}>{value}</dd>
    </div>
  );
}
