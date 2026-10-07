import { createPublicClient, createWalletClient, http, parseAbi } from "viem";
import { polygon } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { config } from "../config";

const redeemAbi = parseAbi([
  "function redeemPositions(address collateralToken, bytes32 parentCollectionId, bytes32 conditionId, uint256[] indexSets)",
]);

/**
 * After UMA resolves a market, winning conditional tokens redeem for pUSD.
 * Contract addresses stay in env because Polymarket has migrated collateral.
 */
export async function redeemWinningShares(input: {
  conditionId: `0x${string}`;
  outcomeIndex: number;
}): Promise<string | null> {
  if (config.executionMode !== "live") return "paper-redeem";
  if (!config.ctfAddress || !config.collateralToken || !config.polygonPrivateKey) {
    throw new Error("live redeem needs CTF_ADDRESS, COLLATERAL_TOKEN, and POLYGON_PRIVATE_KEY");
  }
  const account = privateKeyToAccount(config.polygonPrivateKey as `0x${string}`);
  const wallet = createWalletClient({
    account,
    chain: polygon,
    transport: http(config.polygonRpc),
  });
  createPublicClient({ chain: polygon, transport: http(config.polygonRpc) });
  const indexSet = input.outcomeIndex === 0 ? 1n : 2n;
  return wallet.writeContract({
    address: config.ctfAddress as `0x${string}`,
    abi: redeemAbi,
    functionName: "redeemPositions",
    args: [
      config.collateralToken as `0x${string}`,
      `0x${"0".repeat(64)}`,
      input.conditionId,
      [indexSet],
    ],
  });
}
