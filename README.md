# Lockroom

*Only the locks get bet.* Ticker `$LOCKR`.

Private repo: https://github.com/xzxuuu/solana-sports-dao

A group sports bet funded by token fees, not by anyone's own bankroll. Holders file a daily card, the crowd's strongest calls get bet on Polymarket, and winnings go back to holders. State of the product as of 7 Oct 2026.

The user-facing name lives in `apps/web/lib/brand.ts` (and the signed-message prefix in `packages/shared/src/ballot.ts`). Internal package names (`@dao-bet/*`) and the program (`dao_bet_engine`) keep their original names.

## The game

Once a day, everyone gets **100 points** to spread across a slate of real games. A game has two sides. You back one side per game, and zero means skip. Everyone's points are averaged into a crowd percent per side, and at the close the day's fees are bet like this:

1. Per game, keep the side the crowd leans to. A dead-even game is skipped.
2. Drop anything under **15%**.
3. Keep the strongest **3**. Ties go to the lower proposal index.
4. Split the stake in proportion to what's left.

The rule is `buildBook` in `packages/shared/src/types.ts`. `execute_book` in the Anchor program applies the same rule to on-chain vote weight, and the Anchor test asserts that both pick the same lines.

Every pick is also scored for the leaderboard: what its points would have won or lost if bet at the closing price (`pickScore`). A 40-point pick on a 50¢ winner scores +40.

**Weight.** Once live, a card (and its holder's payout share) counts in proportion to the wallet's `$LOCKR`, but not from a single snapshot. Balances are checked at the open, at `RANDOM_SAMPLES` (12) unannounced times during the day, and at the close. A wallet's weight is the **lowest** balance it showed at any check (`apps/backend/src/holders.ts`). Buying right before a check and selling right after shows up as a dip at every other check. Buying after the open counts from tomorrow, and selling before the close cuts the share. The check times come from a secret seed whose SHA-256 (`sampleCommit`) is public from the open; the seed is revealed after the close at `GET /rounds/:id/snapshot`, alongside the times and final weights (`sampleTimes` in `packages/shared/src/samples.ts`). The keeper posts the opening weights on chain and replaces them with the final ones before the tally.

Accounts owned by a program address (the pump.fun bonding curve, PumpSwap pools, any PDA) never count, and neither do wallets in `EXCLUDED_HOLDERS`. Both the classic token program and Token-2022 are read. Weight is linear on purpose: square-root or capped weights can be beaten by splitting a bag across wallets, and linear can't. In practice season every browser weighs 1.

**Cards are signed, not sent.** A wallet signs `ballotMessage` (`packages/shared/src/ballot.ts`): a gasless signature, so no SOL is needed. The API checks the signature, the snapshot balance, and that it's newer than the wallet's last card. After the close, every card is published at `GET /rounds/:id/cards`, `GET /rounds/:id/snapshot`, and `record_tally` puts the tally and a digest of those cards (`cardsDigest`) on chain.

**Payouts: 90 / 10.** What winning lines pay back is split by `splitReturns` (`packages/shared/src/payout.ts`): 90% to every holder by the day's weight, pickers included, so a forgotten day still pays; 10% back to the treasury, where it rides on the next day's bet (`carryInUsdc` on the round that picks it up, `carryOutUsdc` on the one that sent it). Pushes and lines that sat out aren't wins, so their stake goes back to the treasury in full. In live mode the treasury's share never leaves Polygon: the keeper withdraws only the holders' 90%, and the rest stays as collateral for the next round's orders.

## What a visitor sees

| Route | Page |
| --- | --- |
| `/` | Landing: one headline, tonight's slate as a live scoreboard (the crowd's current locks lit), four one-line steps, and the record once there is one. |
| `/docs` | The fine print: a day's timeline, the rule (with the interactive `buildBook` demo), weight, the money flow, payouts, practice season, risks, and the FAQ. Everything explanatory lives here so the other pages can stay quiet. |
| `/board` | Today's slate. Tap a team to back it, then use ±5, quick chips, +Rest, or Even split. A points ring tracks your 100. The group ticket on the side re-projects live from your unsaved picks, and confetti fires on save. |
| `/results` | Net result, a running P&L chart, every round's ticket with WON/LOST stamps and the full slate, and the leaderboard. |
| `/winnings` | Your season: an editable nickname, score, rank, hit rate, and graded cards. Also on-chain USDC collection for token holders. |

`/history` and `/claim` redirect to the new routes.

Design system "Night game" lives in `apps/web/app/globals.css` (RGB tokens) and `tailwind.config.js`. Volt is action and wins, flare is the crowd, ice is the market, and gold is the leaderboard. Fonts are Big Shoulders, Manrope, and JetBrains Mono.

## Paper mode (default)

Practice mode uses real games, real prices, and real results, and moves no money.

- **Schedule.** The form closes daily at `ROUND_CLOSE_HOUR_UTC` (16:00, noon in New York). Its slate is every game starting in the 24 hours *after* the close, so nothing has kicked off when the bets go in. The next form opens right when the previous one closes.
- **Slate.** One scan of Gamma `/markets?sports_market_types=moneyline`, busiest first across every sport Polymarket lists (NFL, NBA, MLB, NHL, soccer worldwide, college, esports, and the rest), up to 5 pages. Markets are grouped by the league prefix of their event slug and categorized by `categorizeSport`. The busiest games by **24-hour volume** open the day's board: 8 (`OPENING_GAMES`), at most 4 per category. After that, any game that reaches the minimum below joins, two an hour, up to 16 games (`BOARD_GAMES`); nothing is added in the final hour (`additionRoom`). Live rounds are capped at 8 games (`MAX_GAMES`) by the on-chain program until it's changed. A game whose kickoff moved to within 15 minutes of the lock sits out of the live book: the chain still holds its votes, so the keeper skips the line and returns its stake. Each league maps to one of the board's categories through `packages/shared/src/sportTable.ts`, generated by `scripts/sport-table.py` from Polymarket's `/sports` list. A game only qualifies with at least `MIN_VOLUME_USD` (5 000) traded in the last day, `MIN_LIQUIDITY_USD` (10 000) of order-book depth on its thinnest market, and a spread of at most `MAX_SPREAD` (5¢). Leagues that list a yes/no "Will X win" market per side are parsed as three-way games. Slates only grow, so indexes never move and a saved card always means the same sides.
- **Teams.** Colors and W-L records come from Gamma `/teams`; logos come from ESPN's team directory where it covers the league (`apps/backend/src/logos.ts`), else Gamma.
- **Soccer.** A side is the "Yes" token of that team's win market, so a draw loses both sides. NFL/NBA/MLB sides are the two outcome tokens of a single market.
- **Close.** Bets are recorded at the latest price, and the stake is valued at the live SOL price from CoinGecko, falling back to `FALLBACK_SOL_USD`.
- **Settle.** Two hours after kickoff, every side on every closed slate is graded from Polymarket's own resolution (closed market, prices snapped to 1/0, or 0.5/0.5 for a push). A winning line pays `stake / entry price`. A game that never resolves within a week is voided.
- **Identity.** A random `test:<uuid>` in localStorage (`dao-bet-voter`). The leaderboard only ever shows the nickname.
- **Pot.** Paper constants: `PAPER_TREASURY_SOL`, `PAPER_DAILY_FEE_SOL`.

## On-chain program (`anchor/`)

Program id `AnPAy93SKwXmGTcZ6dWJpVkkhec6DbfydsF1ptrzPojw`, Anchor 0.32.1.

| Instruction | Notes |
| --- | --- |
| `initialize_treasury`, `deposit_fees`, `set_bridge_deposit` | Unchanged. |
| `open_round(round_id, onchain_ballots)` | The previous round only has to be closed (not `Open`), so tomorrow can open while today's games are still running. Each round picks one ballot path up front: signed cards (`record_tally`, the launch path) or on-chain ballots (`cast_vote`). The other path is refused for that round (`BallotsOnChain` / `BallotsOffChain`), so a stray on-chain vote can't lock out the card tally. |
| `set_snapshot_root` | Merkle root of holder weights. Set at the open and replaced with the final weights after the close; locked once any ballot or tally lands. |
| `create_proposal(condition_id, outcome_index, game)` | One proposal per side. Up to 8 games / 16 proposals on chain (live rounds). |
| `record_tally(votes, total_weight, cards_root)` | Launch path. After the close, the authority posts the signed cards' tally: weight × points per proposal, summing to exactly `total_weight × 100`, plus a digest of the published cards. It runs once (`TallyLocked`); a day with no cards posts an empty tally. `execute_book` then applies the usual rule. Anyone can rebuild it from `GET /rounds/:id/cards`. |
| `cast_vote(round_id, percents, weight, proof)` | Trustless fallback (unused by the app at launch). `percents` covers every proposal and sums to 100. The proposals whose points change go in `remaining_accounts` (writable, index order). A revote subtracts the old ballot exactly. Weight comes from the snapshot proof. A round with no snapshot refuses votes (`SnapshotMissing`) unless the program is built with `--features dev-voting`, which weighs by live token balance and is for local testing only. |
| `execute_book` | Builds the book from vote weight, sends the total stake to the Polymarket bridge deposit, and stores up to 3 `BookLine { proposal_index, stake_lamports }`. Rounding dust goes to the strongest line. On a signed-card round it waits for the tally (`TallyMissing`), so nobody can execute an empty book the moment the form closes; if the keeper never posts one, anyone can execute after `TALLY_GRACE_SECONDS` (6h) and the day is cancelled rather than stuck. |
| `distribute_winnings(payout_usdc, root)` | Explicit payout, capped by the vault's unassigned USDC. Rounds can settle in any order. |
| `claim_yield` | Merkle claim. Caps total claims at the round's payout and releases them from `accounted_dividend_usdc`. The web app collects every outstanding day with one wallet approval (`claimAll`): claims are packed by serialized size under Solana's 1 232-byte limit (proofs grow with the holder count), and the USDC account is created in the same approval if needed. `/claim` hides days whose claim record already exists on chain. |

Fixed in the rebuild: `accounted_dividend_usdc` was never reduced by claims, so after the first round was claimed, every later win failed with `ZeroPayout`. `tests/dao-bet-engine.mts` covers the percent ballot, revote and missing-account checks, the 3-line book against `buildBook`, the even-split skip, overlapping rounds, a vote with no snapshot, a second win after a full claim, and a book funded from a `record_tally` (timing, authority, the sum rule, and single use), ballot-mode separation, the tally wait on `execute_book`, and an empty-tally day that cancels cleanly.

Merkle leaf (on-chain and in `packages/shared/src/merkle.ts`): SHA-256 of `pubkey || u64 amount LE`. Interior nodes hash the sorted pair, and an odd node is promoted. Holder lists are sorted by wallet everywhere a tree is built (`apps/backend/src/distribution.ts`).

## Live mode

`EXECUTION_MODE=live` refuses to boot without `POLYGON_PRIVATE_KEY`, `POLYGON_WALLET`, `AUTHORITY_KEYPAIR`, `SOLANA_RPC_URL`, `GOVERNANCE_MINT`, and `COLLATERAL_TOKEN`. The keeper in `apps/backend/src/live.ts`:

1. Opens each round on chain with a holder snapshot (also stored as `HolderSnapshot` rows that weigh cards), and creates a proposal per slate side.
2. At the close, posts the signed cards with `record_tally`, calls `execute_book`, and records the bets. Before opening and before executing, it asks the bridge for the keeper wallet's current Solana deposit address and updates the treasury with `set_bridge_deposit` if it changed, so the stake never goes to a stale address.
3. `funding`: once bridged collateral lands on Polygon, fixes and reserves the round's budget. Each line is then bought on its own, `ORDER_LEAD_MINUTES` (20) before its game, through CLOB V2 (`@polymarket/clob-client-v2`, imported on demand) as a fill-or-kill order capped `MAX_SLIPPAGE` (2¢) over the current price. A line whose price fell more than 8¢ (or 25% for longshots) since the lock sits out as `skipped`, as does one that can't fill before its game starts; its stake rides back with the withdrawal. The rule is `fillDecision` in `packages/shared/src/fills.ts`, and paper mode applies the same one.
4. `ordered`: after every line resolves, redeems the round's shares (CTF for standard markets, NegRiskAdapter for neg-risk ones like soccer) and sends its unspent budget plus redemptions to a bridge withdraw address that pays the keeper's Solana wallet. Only one round withdraws at a time.
5. `withdrawing`: when the bridge reports it complete, moves the USDC into the dividend vault and publishes the claim root with `distribute_winnings`, in one transaction.

Rounds overlap, and all of them share one Polygon wallet, so each execution keeps its own ledger: the budget it took, the collateral it still holds, and what each share redeemed for. A round counts only collateral no other round holds, and withdraws only what it's owed. Each step records what it's about to do before doing it, so a crash can't double-spend: an order marked in flight is checked against the wallet's shares before it's retried, and the withdrawal is signed and saved before it's sent, so a retry resends the same transaction (or re-signs only if its nonce went elsewhere). Only a fill-or-kill order the market refused (`OrderKilledError`) is retried at once; any other failure, such as a timeout after the market matched, leaves the line marked as placing until its shares are checked. A round's budget is whatever collateral is left after every other round's unspent budget, redeemed winnings, and unclaimed carry. A reverted withdrawal moved no money, so it's signed again with a fresh nonce.

With `NEXT_PUBLIC_EXECUTION_MODE=live`, the board identifies pickers by wallet and signs cards with `signMessage`, and name changes are signed too. The close picks up wherever a crash left it: a tally already on chain isn't posted twice, an execute already on chain is recorded rather than retried, and the published cards root is restored from chain.

One-time Polygon setup for the keeper's wallet, which trades as a plain EOA (signature type 0, paying from its own address). `POLYGON_WALLET` must be the address of `POLYGON_PRIVATE_KEY` (live mode refuses to boot otherwise). Install `@polymarket/clob-client-v2@1.2` in `apps/backend`. Approve the collateral token (`COLLATERAL_TOKEN`, pUSD) for the CTF Exchange and Neg Risk CTF Exchange, and call `setApprovalForAll` on the CTF contract for the NegRiskAdapter so neg-risk winnings can redeem. Keep a little POL for gas. Market buys have a $1 minimum, so a line smaller than that can't fill and is voided at game start.

The follow-up's bookkeeping (overlapping rounds, crashes mid-order and mid-withdrawal, unfilled lines) is tested against a fake wallet, bridge, and program in `apps/backend/test/live.test.ts`. The CLOB, bridge, and Polygon calls themselves have not run against real money yet.

The Solana half of this (steps 1, 2, and 5 plus holder claims) is tested against the real program on a local validator by `apps/backend/test/keeper.chain.test.ts`.

**The Polymarket half (steps 3 and 4) has not been run with real keys.** Treat it as written-to-spec until it has been exercised with a small mainnet stake.

## Repo map

```
anchor/                 Solana program dao_bet_engine
apps/web/               Next.js 15 App Router, Tailwind 3, Solana wallet adapter (Wallet Standard)
apps/backend/           Hono API, Prisma, Gamma ingest, tick job, live keeper
packages/shared/        buildBook, sport tags, Merkle helpers, nicknames, view types
```

Writes are capped at 8 KB per body and 30 a minute per voter id, with a looser 600 a minute per address as a backstop. The Next proxy doesn't forward the client IP, so the voter id is the real key. The ballot endpoint and the close share a per-round Postgres advisory lock, so a last-second ballot either makes the book or gets a 409. A late close (keeper downtime) leaves out games that have already kicked off.

HTTP (proxied by Next from `/backend/*` to `BACKEND_URL`): `GET /health`, `GET /rounds/current`, `GET /rounds?limit=`, `GET /rounds/:id`, `GET /ballot?voter=`, `POST /ballot {voter, allocations, signedAt?, signature?}`, `GET /rounds/:id/cards`, `GET /rounds/:id/snapshot`, `POST /voter/name {voter, name, signedAt?, signature?}`, `GET /leaderboard?voter=`, `GET /me?voter=`, `GET /stats`, `GET /claim?wallet=`.

## Running it

```bash
npm exec --yes pnpm@10.18.0 -- install
npm exec --yes pnpm@10.18.0 -- --filter @dao-bet/shared build
cp .env.example .env            # one .env at the root feeds backend and web
npm exec --yes pnpm@10.18.0 -- --filter @dao-bet/backend prisma:generate
npm exec --yes pnpm@10.18.0 -- --filter @dao-bet/backend exec prisma db push
npm exec --yes pnpm@10.18.0 -- --filter @dao-bet/backend dev
npm exec --yes pnpm@10.18.0 -- --filter @dao-bet/web dev
```

Postgres: `docker compose up -d`, or Homebrew Postgres 16 into `.pgdata`. On this machine it needs `LC_ALL=en_US.UTF-8` to start (`pg_ctl -D .pgdata -l .pgdata/server.log start`). The local `.env` here points at database `dao_bet_v2` on port 8790, because 8787 belongs to another project. The old `dao_bet` database still holds the earlier sample data.

Anchor: `cd anchor && cargo-build-sbf --tools-version v1.52`, then `anchor idl build -o target/idl/dao_bet_engine.json`, `anchor idl type target/idl/dao_bet_engine.json -o target/types/dao_bet_engine.ts`, and copy the IDL to `apps/web/public/idl/`. `anchor test --skip-build` runs the node test runner against a fresh local validator. Unset `CARGO_TARGET_DIR` if the `.so` doesn't appear in `target/deploy/`.

`@solana/web3.js` is pinned to `1.95.8` in the root `pnpm.overrides` because 1.98+ breaks Anchor 0.32's error reporting.

## Tests

```bash
npm exec --yes pnpm@10.18.0 -- exec turbo run typecheck test
```

| Suite | What it covers |
| --- | --- |
| `packages/shared/test` | `buildBook` edge cases (floor, ties, even splits, top 3), scoring, nicknames, Merkle proofs |
| `apps/backend/test/gamma.test.ts` | The slate parser against real Gamma fixtures (`test/fixtures`): head-to-head and three-way soccer, home/away order, windows, junk markets, resolutions |
| `apps/backend/test/rounds.test.ts` | Schedule, stake split (matches the program's math), slate picking, distribution trees |
| `apps/backend/test/api.test.ts` | Ballot validation, crowd math, privacy, a full day from close to settlement, late closes, limits. Needs `TEST_DATABASE_URL` pointing at a database whose name contains `test` (tables are truncated), for example `createdb dao_bet_test` then `TEST_DATABASE_URL=… pnpm --filter @dao-bet/backend test:db` |
| `apps/backend/test/keeper.chain.test.ts` | The live keeper against a local validator. Start `solana-test-validator --reset --bpf-program <id> anchor/target/deploy/dao_bet_engine.so`, then set `CHAIN_TEST_RPC=http://127.0.0.1:8899` (plus `TEST_DATABASE_URL` for the DB half) |
| `apps/web/test` | Live crowd projection on the board, formatting |
| `anchor/tests` | `pnpm test:chain` from the root (builds nothing; spins up its own validator) |

Suites that need Postgres or a validator skip themselves when their env var is missing.

`NEXT_DIST_DIR=.next-build next build apps/web` builds without touching a running `next dev`.

## Not done

- No mainnet deploy, pump.fun coin, Squads multisig, or audit.
- The live keeper is untested with real funds (see above).
- Paper mode counts each browser equally. On chain, weight is the snapshot token balance.
- Paper identity is a browser id, so it's sybil-able by design. That's fine for practice, not for anything with money.
- `anchor/keys/dao_bet_engine-keypair.json` is committed. It can't upgrade a deployed program, but until the program is deployed, anyone with repo access could claim that address first on mainnet. Deploy (or rotate the id) before the repo is shared more widely.

**Privacy of open picks.** `/ballot` and `/me` return a day's picks only to the wallet that owns them while the day is open: the wallet signs `readMessage` once a day (`apps/backend/src/cards.ts` `mayReadPicks`, valid 24 hours), and the web app caches that signature for 23 hours. Practice browsers use their secret id. The room's totals stay live on the board; every card is published after the lock.
