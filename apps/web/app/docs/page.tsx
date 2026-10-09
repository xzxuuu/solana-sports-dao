import type { Metadata } from "next";
import Link from "next/link";
import { BOARD_GAMES, CONVICTION_FLOOR, MAX_FILLED_LINES, MAX_PRICE_DROP, MAX_PRICE_DROP_SHARE, MAX_SLIPPAGE, OPENING_GAMES, ORDER_LEAD_MINUTES, RANDOM_SAMPLES } from "@dao-bet/shared";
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
                [`Hold ${BRAND.ticker}`, "The token is your vote on what gets bet and your share of every win."],
                ["Make your picks", `Each day you get 100 points to split across the day's games. Saving your picks is free.`],
                ["Top picks get bet", `The room's top ${MAX_FILLED_LINES} teams get bet on Polymarket with that day's trading fees.`],
                ["Collect on wins", "Wins pay out in USDC. 90% goes to every holder, pickers or not. 10% goes into the next day's bet."],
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
                ["16:00 UTC", "Picks open", "The day's games go up: the most-bet games starting in the 24 hours after picks lock."],
                ["All day", "You pick", "Make your picks and change them as often as you like. Your latest picks are the ones that count."],
                ["16:00 UTC next day", "Picks lock", "Everyone's picks are added up and the room's bet is set. None of the games have started yet."],
                [`${ORDER_LEAD_MINUTES} min before each game`, "Each bet goes in", "At the odds right then, so late injury and lineup news is already priced in. If the odds turned against a team since the lock, that bet is skipped."],
                ["Game time", "The games play", "Your picks and the room's bet update as results come in."],
                ["After the games", "Collect", "Once every bet is settled, holders' 90% of the winnings is ready to collect on the Winnings page. The other 10% goes into the next day's bet."],
              ]}
            />
          </Section>

          <Section id="rule" title="The rule">
            <p>
              When picks lock, everyone&apos;s points are added up, with each holder&apos;s points counting in proportion to how much {BRAND.ticker} they hold. Then:
            </p>
            <ol className="my-6 space-y-3">
              {[
                "In each game, only the team the room favors counts. If the room is split exactly evenly, the game is skipped.",
                `Any team with less than ${CONVICTION_FLOOR}% of the room's points is dropped.`,
                `The room's top ${MAX_FILLED_LINES} teams that are left get bet.`,
                "The day's pot is split between them, with more on the teams the room is surest of.",
              ].map((line, index) => (
                <li key={line} className="flex gap-4">
                  <span className="numeral text-2xl leading-none text-volt">{index + 1}</span>
                  <span className="pt-0.5">{line}</span>
                </li>
              ))}
            </ol>
            <p>The board, our server, and the Solana program all run this exact rule, so the real bet always matches the picks. Try it:</p>
            <div className="mt-8 not-prose">
              <RuleDemo />
            </div>
          </Section>

          <Section id="odds" title="Odds and late news">
            <p>
              Picks lock once a day, but the games run for the next 24 hours. A star can get hurt or a lineup can change after the room has
              already decided. So nothing is bought when picks lock. Each bet goes in on its own, about {ORDER_LEAD_MINUTES} minutes before its
              game starts, at the odds right then.
            </p>
            <ul className="my-6 space-y-3">
              <Guarantee>
                If a team&apos;s odds dropped more than {Math.round(MAX_PRICE_DROP * 100)} points since the lock (or {Math.round(MAX_PRICE_DROP_SHARE * 100)}%
                for big underdogs), the market likely knows something the room didn&apos;t. That bet is skipped and its money goes back to the
                treasury.
              </Guarantee>
              <Guarantee>Every bet has a price limit {Math.round(MAX_SLIPPAGE * 100)} cents above the current odds. If it can&apos;t fill at that price, it doesn&apos;t fill at all.</Guarantee>
              <Guarantee>A bet that can&apos;t go in before its game starts is skipped too. Nothing is ever bet on a game in progress.</Guarantee>
            </ul>
            <p>
              Before the lock, you can react to news yourself: change your picks as often as you like, and only your latest ones count. Picks are
              scored at the odds when picks lock, so switching after bad news never hurts you.
            </p>
          </Section>

          <Section id="weight" title="Your weight">
            <p>
              Your picks, and your share of that day&apos;s winnings, count in proportion to how much {BRAND.ticker} you hold. But it&apos;s not a
              single snapshot: your balance is checked when picks open, at {RANDOM_SAMPLES} random times during the day, and when picks lock. Your
              weight is the <em>lowest</em> balance you had at any of those checks.
            </p>
            <p>
              That makes it impossible to game. Buy right before a check and sell right after, and the other checks catch the dip. Buy after picks
              open and you count from tomorrow. Sell before the lock and you only count for what you kept. The only way to count is to hold all day.
            </p>
            <p>
              The check times are set in advance from a secret code. A fingerprint of that code is published when picks open, and the code itself
              after they lock, so anyone can confirm the times weren&apos;t chosen to catch someone. Moving tokens between your own wallets during the
              day counts as a dip for the wallet they left.
            </p>
            <p>
              Every token counts the same, on purpose. Systems that give small holders extra weight are easy to game by splitting one bag across
              many wallets. Straight per-token weight can&apos;t be gamed that way.
            </p>
            <p>
              Picking is free. You approve your picks in your wallet, which is a signature, not a transaction, so there&apos;s no fee and you don&apos;t
              need any SOL. Every day&apos;s picks are published after the lock so anyone can add them up and check them against what was bet.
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
                  Split by how much each wallet held that day, whether or not it made picks. Forget a day and you still get paid.
                </p>
              </div>
              <div className="bg-surface p-6">
                <p className="numeral text-6xl leading-none text-ice">10%</p>
                <p className="mt-3 font-display text-2xl font-black uppercase leading-none">Back in the pot</p>
                <p className="mt-2 text-sm leading-relaxed text-mute">Stays in the treasury and goes into the next day&apos;s bet, on top of that day&apos;s fees.</p>
              </div>
            </div>
            <p className="mt-6">
              The split only applies to winnings. Money that comes back without a win, from a cancelled game or a bet that was skipped, all goes back to
              the treasury for the next day. A losing day pays nothing and costs holders nothing: only that day&apos;s fees, and any carried share, were at stake.
            </p>
            <p>
              Picking doesn&apos;t earn a separate cut. What it gets you is a say in what the room bets and a spot on the leaderboard. Winnings are paid
              in USDC on Solana, and they never expire, so you can collect several days at once.
            </p>
          </Section>

          <Section id="risks" title="Risks">
            <ul className="space-y-3">
              <Risk title="You can lose">Betting loses some days, and some weeks. Polymarket&apos;s odds are sharp, and the room has to beat them to come out ahead.</Risk>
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
  ["Do I have to pick every day?", <p key="a">No. Just holding gets you your full share of every win. Picking gives you a say in what gets bet and a spot on the leaderboard.</p>],
  [
    "Can I pick any game I want?",
    <p key="a">
      Any game on the day&apos;s board. Everyone picks from the same games, drawn from every sport on Polymarket: football, basketball, baseball, hockey,
      soccer, college, esports, and more. Put all 100 points on the one game you know best, or spread them out. Picking from the same games is
      what lets the room agree; if everyone picked different games, no team would ever reach {CONVICTION_FLOOR}%.
    </p>,
  ],
  [
    "How are the games chosen?",
    <p key="a">
      By money. Every game on Polymarket starting in the 24 hours after the lock is ranked by how much was bet on it in the last day. The{" "}
      {OPENING_GAMES} most-bet games open the board, with no more than 4 from any one category. A game also needs at least $5,000 bet that day
      and enough buyers and sellers that the room&apos;s bet gets a fair price. Games that reach that minimum later in the day join too, two
      an hour, up to {BOARD_GAMES} in all, and they&apos;re tagged New. Nothing joins in the last hour before the lock. Once a game is on, it stays on, so your picks stay valid,
      unless Polymarket moves its kickoff to within 15 minutes of the lock: then it sits out. The board is sorted by betting volume and keeps updating, and you can filter it by sport.
    </p>,
  ],
  [
    "Can I buy right before a check and sell right after?",
    <p key="a">
      It won&apos;t work. Your weight is your lowest balance across {RANDOM_SAMPLES + 2} checks, most of them at random times, so a quick
      in-and-out counts as zero. See <a href="#weight" className="text-ink underline decoration-line underline-offset-4">your weight</a>.
    </p>,
  ],
  [
    "Can I change my picks?",
    <p key="a">
      Any time until picks lock. Only your latest picks count. Your own picks are visible to you as you make them, but everyone else&apos;s stay hidden
      until the lock. The room&apos;s split shows on the board once three people have picked. After the lock, every pick is final and published on the Results page.
    </p>,
  ],
  [
    "What if a star gets hurt after the lock?",
    <p key="a">
      Bets don&apos;t go in when picks lock. Each one goes in about {ORDER_LEAD_MINUTES} minutes before its game, at the odds then. If the odds
      turned against that team since the lock, the bet is skipped. See{" "}
      <a href="#odds" className="text-ink underline decoration-line underline-offset-4">odds and late news</a>.
    </p>,
  ],
  ["Why only three bets a day?", <p key="a">Focus. Three teams the room really believes in beat ten it&apos;s lukewarm on, and every extra bet adds trading costs.</p>],
  ["Why not just bet myself?", <p key="a">You can, with your own money. Here the bet comes from the token&apos;s fees, a bad day never touches your wallet, and you get paid when the room is right even if you skipped that day.</p>],
  [
    "Is the room actually smart?",
    <>
      <p key="a">Sometimes. The average of many people&apos;s picks tends to beat most individuals, and the {CONVICTION_FLOOR}% cutoff filters out lone hunches. But Polymarket&apos;s odds are sharp too.</p>
      <p key="b">That&apos;s why the whole record is public: every pick, every bet, and every result is on the Results page. Judge it there.</p>
    </>,
  ],
  ["What if a game is postponed or ends in a tie?", <p key="a">Bets follow Polymarket&apos;s result. A cancelled game returns that bet&apos;s money to the treasury. A tie is a loss on both sides, the way Polymarket settles a soccer draw. In practice, a game that hasn&apos;t resolved within a week is treated as cancelled; with live money, its day waits until Polymarket resolves it.</p>],
  ["Can a whale control the picks?", <p key="a">A big holder gets a big vote, just like they get a big share of the winnings. A team needs 15% of the points the room puts in that day to get a bet, measured against everyone who picked, not the whole token supply. Anyone else can always outvote a big holder on the same game.</p>],
  ["Which wallets work?", <p key="a">Phantom, Solflare, Backpack, and other Solana wallets. Saving your picks is free.</p>],
  ["When can I collect, and in what?", <p key="a">Once every bet from that day is settled, usually within a day of the last game. Winnings are paid in USDC on Solana, and they never expire.</p>],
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
  { chain: "Polygon", title: "Bets", body: "The bridge turns SOL into Polymarket dollars, and each bet goes in just before its game." },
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
