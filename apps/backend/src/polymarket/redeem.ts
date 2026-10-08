import { parseAbi } from "viem";
import { config } from "../config";
import { polygonClients, positionBalance } from "./polygon";

const ctfAbi = parseAbi([
  "function redeemPositions(address collateralToken, bytes32 parentCollectionId, bytes32 conditionId, uint256[] indexSets)",
]);
const negRiskAbi = parseAbi(["function redeemPositions(bytes32 conditionId, uint256[] amounts)"]);

/**
 * After UMA resolves a market, winning outcome tokens redeem for collateral.
 * Standard markets redeem on the Conditional Tokens contract; neg-risk markets
 * (soccer's three-way games among them) redeem through the NegRiskAdapter.
 */
export async function redeemWinningShares(input: {
  conditionId: string;
  outcomeIndex: number;
  tokenId: string;
  negRisk: boolean;
}): Promise<string> {
  if (!config.ctfAddress || !config.collateralToken) {
    throw new Error("live redeem needs CTF_ADDRESS and COLLATERAL_TOKEN");
  }
  const { wallet, reader } = polygonClients();
  const conditionId = `0x${input.conditionId.replace(/^0x/, "")}` as `0x${string}`;
  let hash: `0x${string}`;
  if (input.negRisk) {
    const held = await positionBalance(input.tokenId);
    const amounts = input.outcomeIndex === 0 ? [held, 0n] : [0n, held];
    hash = await wallet.writeContract({
      address: config.negRiskAdapter as `0x${string}`,
      abi: negRiskAbi,
      functionName: "redeemPositions",
      args: [conditionId, amounts],
    });
  } else {
    hash = await wallet.writeContract({
      address: config.ctfAddress as `0x${string}`,
      abi: ctfAbi,
      functionName: "redeemPositions",
      args: [config.collateralToken as `0x${string}`, `0x${"0".repeat(64)}`, conditionId, [input.outcomeIndex === 0 ? 1n : 2n]],
    });
  }
  // viem returns a reverted receipt rather than throwing, so check it: a reverted redeem paid nothing.
  const receipt = await reader.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`redeem ${hash} reverted`);
  return hash;
}
