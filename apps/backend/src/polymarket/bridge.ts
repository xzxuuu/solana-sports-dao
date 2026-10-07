import { config } from "../config";

export type BridgeAddresses = {
  evm: string;
  svm: string;
  btc?: string;
};

type BridgeResponse = {
  address: BridgeAddresses;
  note?: string;
};

export type BridgeTransaction = {
  status?: string;
  txHash?: string;
  fromAmountBaseUnit?: string;
  toTokenAddress?: string;
};

export async function createDepositAddresses(polygonWallet: `0x${string}`): Promise<BridgeAddresses> {
  const body = await postJson<BridgeResponse>("/deposit", { address: polygonWallet });
  return body.address;
}

export async function createWithdrawAddresses(input: {
  polygonWallet: `0x${string}`;
  recipientAddr: string;
  toTokenAddress?: string;
}): Promise<BridgeAddresses> {
  const body = await postJson<BridgeResponse>("/withdraw", {
    address: input.polygonWallet,
    toChainId: config.solanaChainId,
    toTokenAddress: input.toTokenAddress ?? config.solanaUsdcMint,
    recipientAddr: input.recipientAddr,
  });
  return body.address;
}

export async function bridgeStatus(address: string): Promise<BridgeTransaction[]> {
  const response = await fetch(`${config.bridgeUrl}/status/${address}`);
  if (!response.ok) {
    throw new Error(`bridge status ${response.status}`);
  }
  const body = (await response.json()) as { transactions?: BridgeTransaction[] };
  return body.transactions ?? [];
}

async function postJson<T>(pathname: string, payload: unknown): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (config.builderCode) headers["X-Builder-Code"] = config.builderCode;
  const response = await fetch(`${config.bridgeUrl}${pathname}`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(`bridge ${pathname} failed with ${response.status}: ${await response.text()}`);
  }
  return (await response.json()) as T;
}
