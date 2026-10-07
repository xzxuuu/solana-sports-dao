import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(__dirname, "../../../.env") });
dotenv.config();

export const config = {
  executionMode: process.env.EXECUTION_MODE === "live" ? "live" : "paper",
  port: Number(process.env.PORT ?? 8787),
  databaseUrl: process.env.DATABASE_URL ?? "postgresql://dao:dao@localhost:5432/dao_bet",
  solanaRpc: process.env.SOLANA_RPC_URL ?? "",
  programId: process.env.PROGRAM_ID ?? "AnPAy93SKwXmGTcZ6dWJpVkkhec6DbfydsF1ptrzPojw",
  governanceMint: process.env.GOVERNANCE_MINT ?? "",
  authorityKeypair: process.env.AUTHORITY_KEYPAIR ?? "",
  creatorKeypair: process.env.CREATOR_KEYPAIR ?? "",
  polygonRpc: process.env.POLYGON_RPC_URL ?? "https://polygon-rpc.com",
  polygonPrivateKey: process.env.POLYGON_PRIVATE_KEY ?? "",
  builderCode: process.env.POLYMARKET_BUILDER_CODE ?? "",
  solanaChainId: process.env.SOLANA_CHAIN_ID ?? "1151111081099710",
  solanaUsdcMint:
    process.env.SOLANA_USDC_MINT ?? "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  dividendUsdcAccount: process.env.DIVIDEND_USDC_ACCOUNT ?? "",
  ctfAddress: process.env.CTF_ADDRESS ?? "",
  collateralToken: process.env.COLLATERAL_TOKEN ?? "",
  gammaUrl: "https://gamma-api.polymarket.com",
  bridgeUrl: "https://bridge.polymarket.com",
  clobUrl: "https://clob.polymarket.com",
  proposalsPerSport: 2,
};

export function assertLiveConfig(): void {
  const missing = [
    ["POLYGON_PRIVATE_KEY", config.polygonPrivateKey],
    ["AUTHORITY_KEYPAIR", config.authorityKeypair],
    ["SOLANA_RPC_URL", config.solanaRpc],
    ["GOVERNANCE_MINT", config.governanceMint],
  ].filter(([, value]) => !value);
  if (missing.length > 0) {
    throw new Error(
      `live mode is missing ${missing.map(([key]) => key).join(", ")}`,
    );
  }
}
