# DAO-Bet

Community sports index on Solana. Holders vote each day on NFL, MLB, NBA, and Soccer moneylines. The keeper routes the winning stake through Polymarket's bridge and CLOB V2, then brings USDC back for merkle claims.

`EXECUTION_MODE=paper` runs the board and a simulated settlement with no keys. `EXECUTION_MODE=live` uses the Polymarket bridge, CLOB, and the Anchor treasury. Live mode fails closed when keys are missing.

## Layout

- `anchor/` — `dao_bet_engine` program
- `apps/web` — Next.js voting, claim, and history UI
- `apps/backend` — Gamma ingest, bridge/CLOB worker, Hono API
- `packages/shared` — sport categories and the merkle helper used on-chain and off-chain

The program is built with Anchor 0.32.1, matching the local `anchor` CLI.

## Run the paper board

```bash
pnpm install
pnpm --filter @dao-bet/shared build
docker compose up -d
cp .env.example .env
pnpm --filter @dao-bet/backend prisma:generate
pnpm --filter @dao-bet/backend dev
pnpm --filter @dao-bet/web dev
```

The API listens on port 8787. The site is at http://localhost:3000.

## Program tests

Generate a local validator wallet once, then run the suite:

```bash
solana-keygen new --no-bip39-passphrase -o anchor/test-wallet.json
cd anchor && anchor test
```

The default Solana platform-tools (v1.48) cannot parse newer crates. If `anchor build` stops on `edition2024`, build the program with platform-tools v1.52, which is already cached by recent Solana installs:

```bash
cd anchor && cargo-build-sbf --tools-version v1.52
```
