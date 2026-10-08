import type { Metadata } from "next";
import Link from "next/link";
import { CONVICTION_FLOOR, MAX_FILLED_LINES, MAX_GAMES, MAX_PRICE_DROP, MAX_PRICE_DROP_SHARE, MAX_SLIPPAGE, ORDER_LEAD_MINUTES, RANDOM_SAMPLES } from "@dao-bet/shared";
import { PageHeader } from "../../components/PageHeader";
import { RuleDemo } from "../../components/RuleDemo";
import { BRAND } from "../../lib/brand";

export const metadata: Metadata = {
  title: "How it works",
  description: `The rules, the money flow, payouts, and the fine print for ${BRAND.name}.`,
};

const SECTIONS = [
  { id: "short", label: "The short version" },
  { id: "day", label: "A day" },
  { id: "rule", label: "The rule" },
  { id: "odds", label: "Odds and late news" },
  { id: "weight", label: "Your weight" },
  { id: "money", label: "Where the money goes" },
  { id: "payouts", label: "Payouts" },
  { id: "practice", label: "Practice season" },
  { id: "risks", label: "Risks" },
  { id: "faq", label: "FAQ" },
];

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <PageHeader title="How it works">Everything {BRAND.name} does with your picks and the token&apos;s money, in the order it happens.</PageHeader>

      <div className="grid gap-12 pb-16 pt-12 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="On this page" className="hidden lg:block">
          <ul className="sticky top-24 space-y-2.5 border-l border-line pl-4">
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`} className="text-xs font-medium text-mute transition hover:text-ink">
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <article className="min-w-0 max-w-3xl space-y-20">
          <Section id="short" title="The short version">
            <ol className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2">
              {[
                [`Hold ${BRAND.ticker}`, "Holding the token is your seat at the table and your share of every win."],
                ["Call the slate", `Each day you get 100 points to spread across up to ${MAX_GAMES} games. Signing your card is free.`],
                ["The locks get bet", `The crowd's ${MAX_FILLED_LINES} surest calls take that day's trading fees as a stake on Polymarket.`],
                ["Collect on wins", "Winnings come back as USDC. 90% goes to every holder, pickers included. 10% goes back into the pot."],
              ].map(([title, body], index) => (
                <li key={title} className="bg-surface p-6">
                  <p className="numeral text-base text-volt">0{index + 1}</p>
                  <h3 className="mt-3 font-display text-2xl font-black uppercase leading-none">{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-mute">{body}</p>
                </li>
              ))}
            </ol>
          </Section>

          <Section id="day" title="A day, start to finish">
            <Timeline
              steps={[
                ["16:00 UTC", "The form opens", "The first balance check runs and the slate is drawn: the busiest games starting in the 24 hours after the next close."],
                ["All day", "You pick", "Fill in your card and change it as often as you like. Each new signature replaces the last. Balances get checked at random."],
                ["16:00 UTC next day", "The form locks", `The book is built from everyone's cards and the stake goes to Polymarket. Nothing on the slate has started yet.`],
                [`${ORDER_LEAD_MINUTES} min before each game`, "Each line is bought", "At the price then, so injury and lineup news is already priced in. A line the market turned on since the lock sits out."],
                ["Game time", "The games play", "Your card and the group ticket update live as results come in."],
                ["Resolved", "Claims open", "Once every line settles, holders' 90% of the winnings returns as USDC, claimable from the Winnings page. The other 10% rides on the next day."],
              ]}
            />
          </Section>

          <Section id="rule" title="The rule">
            <p>
              At the lock, every card is averaged into a crowd percentage per side, each weighted by its holder&apos;s snapshot balance. Then, in this order:
            </p>
            <ol className="my-6 space-y-3">
              {[
                "In each game, only the side the crowd leans to counts. A dead-even game is skipped.",
                `Anything under ${CONVICTION_FLOOR}% of the crowd's points is dropped.`,
                `The ${MAX_FILLED_LINES} strongest sides that are left get a ticket.`,
                "The day's stake is split across them in proportion to the crowd's numbers.",
              ].map((line, index) => (
                <li key={line} className="flex gap-4">
                  <span className="numeral text-2xl leading-none text-volt">{index + 1}</span>
                  <span className="pt-0.5">{line}</span>
                </li>
              ))}
            </ol>
            <p>The same rule runs on the board, in the keeper, and inside the Solana program, so the bet can&apos;t drift from the cards. Try it:</p>
            <div className="mt-8 not-prose">
              <RuleDemo />
            </div>
          </Section>

          <Section id="odds" title="Odds and late news">
            <p>
              The form locks once a day, but the games run for the 24 hours after it. A star can get hurt, or a lineup can change, after the room
              has already made its call. So nothing is bought at the lock. The day&apos;s stake is set aside, and each line is bought on its own,
              about {ORDER_LEAD_MINUTES} minutes before its game starts, at the price then.
            </p>
            <ul className="my-6 space-y-3">
              <Guarantee>
                If a line&apos;s price fell more than {Math.round(MAX_PRICE_DROP * 100)}¢ since the lock (or {Math.round(MAX_PRICE_DROP_SHARE * 100)}% of its
                price, for longshots), the market knows something the room didn&apos;t. That line sits out and its stake comes back.
              </Guarantee>
              <Guarantee>Every order is fill-or-kill with a cap {Math.round(MAX_SLIPPAGE * 100)}¢ over the current price, so a thin order book can&apos;t fill it badly.</Guarantee>
              <Guarantee>A line that can&apos;t be bought before its game starts sits out too. Nothing is ever bet on a game in progress.</Guarantee>
            </ul>
            <p>
              Before the lock, you&apos;re the safety net: change your card as often as you like, and the newest signature is the one that counts.
              Cards are scored at the lock price, so moving your points after news is the right call, not a penalty.
            </p>
          </Section>

          <Section id="weight" title="Your weight">
            <p>
              Your card, and your share of that day&apos;s payout, count in proportion to your {BRAND.ticker}. Not a single snapshot, though:
              balances are checked when the form opens, at {RANDOM_SAMPLES} unannounced moments through the day, and at the close. Your weight is
              the <em>lowest</em> balance you showed at any of them.
            </p>
            <p>
              That makes the day impossible to game. Buy right before a check and sell right after, and every other check sees the dip. Buy after
              the form opens and you count from tomorrow. Sell before the close and your share drops to what you kept. The only way to count is to
              hold all day.
            </p>
            <p>
              The check times come from a secret seed. Its fingerprint is published the moment the form opens and the seed itself after the close,
              so anyone can confirm the times were fixed in advance, not picked to catch someone. Moving tokens between your own wallets mid-day
              counts as a dip for the wallet they left.
            </p>
            <p>
              Weight is linear on purpose. Square roots or caps sound fairer, but anyone can split a bag across ten wallets to game them. Linear
              weight is the only kind that wallet-splitting can&apos;t beat.
            </p>
            <p>
              Picking costs nothing. You sign your card with your wallet: it&apos;s a signature, not a transaction, so there&apos;s no fee and no SOL
              needed. Every signed card is published after the close so anyone can re-add the tally and check it against what the program bet.
            </p>
          </Section>

          <Section id="money" title="Where the money goes">
            <Flow />
            <ul className="mt-8 space-y-3">
              <Guarantee>SOL can only leave the treasury to the Polymarket deposit address stored in the program, and never more than the day&apos;s cap.</Guarantee>
              <Guarantee>USDC can only leave the dividend vault through a holder&apos;s own claim, checked against a published Merkle root.</Guarantee>
              <Guarantee>Between the deposit and the withdrawal, funds sit in the operator&apos;s Polymarket wallet. That&apos;s the one trusted hop. Every order and transfer is public on Polygon.</Guarantee>
            </ul>
          </Section>

          <Section id="payouts" title="Payouts">
            <div className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-[1.6fr_1fr]">
              <div className="bg-surface p-6">
                <p className="numeral text-6xl leading-none text-volt">90%</p>
                <p className="mt-3 font-display text-2xl font-black uppercase leading-none">Every holder</p>
                <p className="mt-2 text-sm leading-relaxed text-mute">
                  Split by each wallet&apos;s weight for the day, whether or not it picked. Pickers are holders, so they&apos;re paid the same way.
                  Forget a day and you still collect.
                </p>
              </div>
              <div className="bg-surface p-6">
                <p className="numeral text-6xl leading-none text-ice">10%</p>
                <p className="mt-3 font-display text-2xl font-black uppercase leading-none">Back in the pot</p>
                <p className="mt-2 text-sm leading-relaxed text-mute">Stays in the treasury and rides on the next day&apos;s bet, on top of that day&apos;s fees.</p>
              </div>
            </div>
            <p className="mt-6">
              The split applies to what winning lines pay back. Money that comes back without a win, from a pushed game or a line that sat out
              because its price moved, all goes back to the treasury for the next day. A losing day pays nothing and costs holders nothing: only that
              day&apos;s fees were at stake.
            </p>
            <p>
              Picking pays in influence and standing, not a separate cut: your card shapes what the room bets, and every card is scored on the
              leaderboard at the lock price. Winnings are paid in USDC on Solana. Claims never expire and stack across days.
            </p>
          </Section>

          <Section id="practice" title="Practice season">
            <p>
              Until the token launches, {BRAND.name} runs in practice mode: real games, real Polymarket prices, real results, and no money. Anyone
              can play from a browser, every card is scored, and the record you see on the Results page is the record the crowd is building
              before a cent is at stake.
            </p>
          </Section>

          <Section id="risks" title="Risks">
            <ul className="space-y-3">
              <Risk title="You can lose">Betting loses some days, and some weeks. Polymarket prices are sharp, and the crowd has to beat them to come out ahead.</Risk>
              <Risk title="Fees aren't guaranteed">The pot is a slice of trading fees. If nobody trades the token, there&apos;s nothing to bet.</Risk>
              <Risk title="Unaudited code">The Solana program and the keeper haven&apos;t been audited. Bugs can lose funds.</Risk>
              <Risk title="One trusted hop">While bets are live, funds sit in a wallet the operator controls. Bridges and Polymarket can pause, fail, or change their fees.</Risk>
              <Risk title="Rules where you live">Prediction markets and pooled betting are restricted or illegal in some places. You&apos;re responsible for whether you can take part. Nothing here is financial advice or a promise of returns.</Risk>
            </ul>
          </Section>

          <Section id="faq" title="FAQ">
            <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
              {FAQ.map(([question, answer]) => (
                <details key={question} className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-6 py-5 font-display text-xl font-black uppercase leading-tight transition hover:text-volt [&::-webkit-details-marker]:hidden">
                    {question}
                    <span className="text-lg text-mute transition group-open:rotate-45">+</span>
                  </summary>
                  <div className="space-y-3 px-6 pb-6 leading-relaxed text-mute">{answer}</div>
                </details>
              ))}
            </div>
          </Section>

          <div className="flex flex-wrap items-center justify-between gap-6 rounded-2xl border border-line bg-surface px-6 py-8">
            <p className="font-display text-3xl font-black uppercase leading-none">Seen enough?</p>
            <Link href="/board" className="btn-volt">
              Make tonight&apos;s picks
            </Link>
          </div>
        </article>
      </div>
    </div>
  );
}

const FAQ: [string, React.ReactNode][] = [
  ["Do I have to pick every day?", <p key="a">No. Holding is enough to collect your full share of every win. Picking gives you a say in what gets bet and a place on the leaderboard.</p>],
  [
    "Can I pick any game I want?",
    <p key="a">
      Any game on the day&apos;s slate, and that&apos;s the point. The crowd only has an opinion when people overlap, so everyone picks from the
      same slate of up to {MAX_GAMES} games, drawn from every sport on Polymarket: NFL, NBA, MLB, NHL, soccer, college, esports, and more. Put
      all 100 points on the one game you know best, or spread them. If everyone picked their own games, nothing would ever clear the{" "}
      {CONVICTION_FLOOR}% bar.
    </p>,
  ],
  [
    "How are the games chosen?",
    <p key="a">
      By money. Every game on Polymarket starting in the 24 hours after the lock is ranked by what&apos;s been traded on it in the last day, and
      the {MAX_GAMES} busiest make the slate, at most 4 from any one sport. A game also needs at least $5,000 traded that day, plenty of
      order-book depth, and a spread of a few cents, so the price means something and the group&apos;s bet fills fairly. Games listed later can
      fill empty slots, but a game never leaves the slate once it&apos;s on it. The board lists them busiest first, and you can filter by sport.
    </p>,
  ],
  [
    "Can I buy before the snapshot and sell right after?",
    <p key="a">
      There&apos;s no single snapshot to time. Your weight is your lowest balance across {RANDOM_SAMPLES + 2} checks, most of them at
      unannounced times, so a quick in-and-out shows up as a zero. See <a href="#weight" className="text-ink underline decoration-line underline-offset-4">your weight</a>.
    </p>,
  ],
  [
    "Can I change my picks?",
    <p key="a">
      Any time until the form locks. Sign a new card and it replaces the old one; only your latest counts. After the lock the cards are final and get
      published.
    </p>,
  ],
  [
    "What if a star gets hurt after the lock?",
    <p key="a">
      Lines aren&apos;t bought at the lock. Each one is bought about {ORDER_LEAD_MINUTES} minutes before its game, at the price then, and if the
      market has turned on it since the lock it sits out and its stake comes back. See{" "}
      <a href="#odds" className="text-ink underline decoration-line underline-offset-4">odds and late news</a>.
    </p>,
  ],
  ["Why only three bets a day?", <p key="a">Concentration. Three lines the crowd really believes in beat ten it half-believes in, and every extra line adds trading costs.</p>],
  ["Why not just bet myself?", <p key="a">You can, with your own money. Here the stake is the token&apos;s fees, a bad day never touches your wallet, and you get paid when the crowd is right even if you skipped that day.</p>],
  [
    "Is the crowd actually smart?",
    <>
      <p key="a">Sometimes. Averages of many independent guesses tend to beat most individuals, and the {CONVICTION_FLOOR}% bar throws out lone hunches. But Polymarket is itself a crowd, and a sharp one.</p>
      <p key="b">That&apos;s why practice season exists: the record is public and graded from real results before any money moves. Judge it there.</p>
    </>,
  ],
  ["What if a game is postponed or ends in a tie?", <p key="a">Each line follows Polymarket&apos;s resolution. A push returns that line&apos;s stake; a game that never resolves within a week is treated as a push.</p>],
  ["Can a whale control the picks?", <p key="a">A big holder has a big vote, the same way they have a big share of the payouts. They can&apos;t make a side clear the bar alone unless they hold a big slice of the supply, and the crowd can always outvote them.</p>],
  ["Which wallets work?", <p key="a">Phantom, Solflare, Backpack, and any other Solana wallet that supports the Wallet Standard. Signing a card is free.</p>],
  ["When can I claim, and in what?", <p key="a">After every line from that day has settled, usually within a day of the last game. Winnings are USDC on Solana. Unclaimed winnings stay yours and stack.</p>],
];

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="mb-6 font-display text-4xl font-black uppercase leading-none sm:text-5xl">{title}</h2>
      <div className="space-y-4 leading-relaxed text-ink/80">{children}</div>
    </section>
  );
}

function Timeline({ steps }: { steps: [string, string, string][] }) {
  return (
    <ol className="relative space-y-8 border-l border-line pl-8">
      {steps.map(([when, title, body]) => (
        <li key={title} className="relative">
          <span className="absolute -left-[37px] top-1 h-3 w-3 rounded-full border-2 border-volt bg-night" />
          <p className="text-xs font-medium text-mute">{when}</p>
          <p className="mt-1 font-display text-2xl font-black uppercase leading-none">{title}</p>
          <p className="mt-1.5 text-sm leading-relaxed text-mute">{body}</p>
        </li>
      ))}
    </ol>
  );
}

const FLOW: { chain: "Solana" | "Polygon"; title: string; body: string }[] = [
  { chain: "Solana", title: "Trading fees", body: `Every ${BRAND.ticker} trade on pump.fun pays a creator fee in SOL.` },
  { chain: "Solana", title: "Treasury", body: "The keeper sweeps fees into the program's treasury." },
  { chain: "Solana", title: "The lock", body: "At the close, the program sends the day's stake to Polymarket's deposit address." },
  { chain: "Polygon", title: "Bets", body: "The bridge turns SOL into Polymarket dollars, and each line is bought on the order book just before its game." },
  { chain: "Polygon", title: "Results", body: "Winning shares are redeemed once the market resolves." },
  { chain: "Solana", title: "Claims", body: "Holders' 90% bridges back as USDC into the dividend vault, ready to claim. The treasury's 10% stays put for the next day's bet." },
];

function Flow() {
  return (
    <ol className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
      {FLOW.map((step, index) => (
        <li key={step.title} className="relative bg-surface p-5">
          <div className="flex items-center justify-between">
            <span className="numeral text-3xl leading-none text-mute">{index + 1}</span>
            <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${step.chain === "Solana" ? "border-volt/40 text-volt" : "border-ice/40 text-ice"}`}>
              {step.chain}
            </span>
          </div>
          <p className="mt-4 font-display text-2xl font-black uppercase leading-none">{step.title}</p>
          <p className="mt-2 text-sm leading-relaxed text-mute">{step.body}</p>
        </li>
      ))}
    </ol>
  );
}

function Guarantee({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-3 text-sm leading-relaxed">
      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-volt" />
      <span>{children}</span>
    </li>
  );
}

function Risk({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <li className="rounded-2xl border border-line bg-surface px-5 py-4">
      <p className="font-display text-xl font-black uppercase leading-none">{title}</p>
      <p className="mt-1.5 text-sm leading-relaxed text-mute">{children}</p>
    </li>
  );
}
