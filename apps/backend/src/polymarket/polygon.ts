import { TransactionReceiptNotFoundError, createPublicClient, createWalletClient, encodeFunctionData, http, keccak256, parseAbi, parseTransaction } from "viem";
import { polygon } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { config } from "../config";

const erc20 = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);
const erc1155 = parseAbi(["function balanceOf(address owner, uint256 id) view returns (uint256)"]);

export function polygonClients() {
  if (!config.polygonPrivateKey) throw new Error("POLYGON_PRIVATE_KEY is not set");
  const account = privateKeyToAccount(config.polygonPrivateKey as `0x${string}`);
  return {
    account,
    wallet: createWalletClient({ account, chain: polygon, transport: http(config.polygonRpc) }),
    reader: createPublicClient({ chain: polygon, transport: http(config.polygonRpc) }),
  };
}

function collateral(): `0x${string}` {
  if (!config.collateralToken) throw new Error("COLLATERAL_TOKEN is not set");
  return config.collateralToken as `0x${string}`;
}

/** Collateral (pUSD) the Polygon wallet holds, in base units. */
export async function collateralBalance(): Promise<bigint> {
  const { account, reader } = polygonClients();
  return reader.readContract({ address: collateral(), abi: erc20, functionName: "balanceOf", args: [account.address] });
}

/**
 * Sign a collateral transfer without sending it. The caller stores the raw
 * transaction first, so after a crash it resends the same transaction (same
 * nonce) rather than signing a second payment.
 */
export async function signCollateralTransfer(to: string, amount: bigint): Promise<{ hash: `0x${string}`; raw: `0x${string}` }> {
  const { account, wallet } = polygonClients();
  const request = await wallet.prepareTransactionRequest({
    account,
    chain: polygon,
    to: collateral(),
    data: encodeFunctionData({ abi: erc20, functionName: "transfer", args: [to as `0x${string}`, amount] }),
  });
  const raw = await wallet.signTransaction(request);
  return { hash: keccak256(raw), raw };
}

/**
 * Get a signed transaction mined. Returns "mined" once it has a successful
 * receipt, or "stale" if its nonce went to a different transaction, so it can
 * never land and is safe to re-sign.
 */
/** The transfer mined but failed on chain, so no money moved and its nonce is used up. */
export class TransferReverted extends Error {}

/**
 * The receipt, or null only when the chain has none for this hash. A lookup that
 * fails (the RPC is down) throws instead: reading that as "no receipt" would let a
 * transfer that already mined be signed and sent again.
 */
async function receiptOrNull(hash: `0x${string}`) {
  try {
    return await polygonClients().reader.getTransactionReceipt({ hash });
  } catch (error) {
    if (error instanceof TransactionReceiptNotFoundError) return null;
    throw error;
  }
}

export async function sendSigned(raw: `0x${string}`, hash: `0x${string}`): Promise<"mined" | "stale"> {
  const { account, reader } = polygonClients();
  const receipt = await receiptOrNull(hash);
  if (receipt) {
    if (receipt.status !== "success") throw new TransferReverted(`polygon transaction ${hash} reverted`);
    return "mined";
  }
  try {
    await reader.sendRawTransaction({ serializedTransaction: raw });
  } catch (error) {
    const { nonce } = parseTransaction(raw);
    const used = await reader.getTransactionCount({ address: account.address, blockTag: "latest" });
    if (nonce !== undefined && used > nonce && !(await receiptOrNull(hash))) return "stale";
    // Already known to the node is fine; anything else is a real failure.
    if (!/already known|known transaction/i.test(String(error))) throw error;
  }
  const mined = await reader.waitForTransactionReceipt({ hash });
  if (mined.status !== "success") throw new TransferReverted(`polygon transaction ${hash} reverted`);
  return "mined";
}

/** Outcome-token balance held by the Polygon wallet. */
export async function positionBalance(tokenId: string): Promise<bigint> {
  const { account, reader } = polygonClients();
  return reader.readContract({
    address: config.ctfAddress as `0x${string}`,
    abi: erc1155,
    functionName: "balanceOf",
    args: [account.address, BigInt(tokenId)],
  });
}
