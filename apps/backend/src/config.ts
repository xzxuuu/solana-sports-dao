import dotenv from "dotenv";
import path from "path";
import { privateKeyToAccount } from "viem/accounts";

dotenv.config({ path: path.resolve(__dirname, "../../../.env") });
dotenv.config();

const SOL = 1_000_000_000;

export const config = {
  executionMode: process.env.EXECUTION_MODE === "live" ? "live" : "paper",
  port: num(process.env.PORT, 8787),
  databaseUrl: process.env.DATABASE_URL ?? "postgresql://dao:dao@localhost:5432/dao_bet",
  solanaRpc: process.env.SOLANA_RPC_URL ?? "",
  programId: process.env.PROGRAM_ID ?? "AnPAy93SKwXmGTcZ6dWJpVkkhec6DbfydsF1ptrzPojw",
  governanceMint: process.env.GOVERNANCE_MINT ?? "",
  /** Wallets that never vote or collect, such as the creator or a team allocation. Comma-separated. */
  excludedHolders: (process.env.EXCLUDED_HOLDERS ?? "").split(",").map((wallet) => wallet.trim()).filter(Boolean),
  authorityKeypair: process.env.AUTHORITY_KEYPAIR ?? "",
  creatorKeypair: process.env.CREATOR_KEYPAIR ?? "",
  polygonRpc: process.env.POLYGON_RPC_URL ?? "https://polygon-rpc.com",
  polygonPrivateKey: process.env.POLYGON_PRIVATE_KEY ?? "",
  polygonWallet: process.env.POLYGON_WALLET ?? "",
  builderCode: process.env.POLYMARKET_BUILDER_CODE ?? "",
  solanaChainId: process.env.SOLANA_CHAIN_ID ?? "1151111081099710",
  solanaUsdcMint:
    process.env.SOLANA_USDC_MINT ?? "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  ctfAddress: process.env.CTF_ADDRESS ?? "0x4D97DCd97eC945f40cF65F87097ACe5EA0476045",
  negRiskAdapter: process.env.NEG_RISK_ADAPTER ?? "0xd91E80cF2E7be2e162c6513ceD06f1dD0dA35296",
  collateralToken: process.env.COLLATERAL_TOKEN ?? "",
  gammaUrl: "https://gamma-api.polymarket.com",
  bridgeUrl: "https://bridge.polymarket.com",
  clobUrl: "https://clob.polymarket.com",

  /** The form closes every day at this UTC hour. 16:00 UTC is noon in New York. */
  closeHourUtc: clampInt(process.env.ROUND_CLOSE_HOUR_UTC, 16, 0, 23),
  /** First pass takes this many games per sport, then the slate fills by trading volume. */
  /** A game only makes the slate if its thinnest market has this much order-book depth, so the bet can fill. */
  minLiquidityUsd: num(process.env.MIN_LIQUIDITY_USD, 10_000),
  /** ...and a bid-ask spread no wider than this (0.05 = five cents). */
  maxSpread: num(process.env.MAX_SPREAD, 0.05),
  /** ...and at least this many dollars traded on it in the last 24 hours. */
  minVolumeUsd: num(process.env.MIN_VOLUME_USD, 5_000),

  /** Paper mode stands in for the on-chain treasury with these numbers. */
  paperTreasuryLamports: String(Math.round(num(process.env.PAPER_TREASURY_SOL, 18.4) * SOL)),
  paperDailyFeeLamports: String(Math.round(num(process.env.PAPER_DAILY_FEE_SOL, 1.82) * SOL)),
  /** Sites that may read open picks. A read proof is only honored when it was signed on one of these hosts. */
  siteHosts: (process.env.SITE_HOSTS ?? "localhost:3000,127.0.0.1:3000").split(",").map((host) => host.trim()).filter(Boolean),
  /** Shared with the web app's proxy. It's how the backend learns the real visitor's address behind that proxy. */
  proxySecret: process.env.PROXY_SECRET ?? "",
  /** Used when the live SOL price can't be fetched. */
  fallbackSolUsd: num(process.env.FALLBACK_SOL_USD, 150),
};

/** A numeric setting: blank or non-numeric falls back to the default rather than becoming 0 or NaN. */
function num(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const value = num(raw, fallback);
  if (!Number.isInteger(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function assertLiveConfig(): void {
  const missing = [
    ["POLYGON_PRIVATE_KEY", config.polygonPrivateKey],
    ["POLYGON_WALLET", config.polygonWallet],
    ["AUTHORITY_KEYPAIR", config.authorityKeypair],
    ["SOLANA_RPC_URL", config.solanaRpc],
    ["GOVERNANCE_MINT", config.governanceMint],
    ["COLLATERAL_TOKEN", config.collateralToken],
  ].filter(([, value]) => !value);
  if (missing.length > 0) {
    throw new Error(
      `live mode is missing ${missing.map(([key]) => key).join(", ")}`,
    );
  }
  // The bridge deposits to POLYGON_WALLET, while the keeper trades, redeems, and withdraws from
  // the private key's own address. If they differ, the stake lands where the keeper can't spend it.
  const signer = privateKeyToAccount(config.polygonPrivateKey as `0x${string}`).address;
  if (signer.toLowerCase() !== config.polygonWallet.toLowerCase()) {
    throw new Error(`POLYGON_WALLET (${config.polygonWallet}) must be the address of POLYGON_PRIVATE_KEY (${signer})`);
  }
}
