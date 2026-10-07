import { createPublicClient, createWalletClient, http, parseAbi } from "viem";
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

export async function sendCollateral(to: string, amount: bigint): Promise<string> {
  const { wallet, reader } = polygonClients();
  const hash = await wallet.writeContract({
    address: collateral(),
    abi: erc20,
    functionName: "transfer",
    args: [to as `0x${string}`, amount],
  });
  await reader.waitForTransactionReceipt({ hash });
  return hash;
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
