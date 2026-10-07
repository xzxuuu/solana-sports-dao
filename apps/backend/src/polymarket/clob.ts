import { config, assertLiveConfig } from "../config";

export type BuyRequest = {
  conditionId: string;
  tokenId: string;
  negRisk: boolean;
  usdcAmount: number;
};

/**
 * Live orders go through CLOB V2 (`@polymarket/clob-client-v2`): pUSD collateral,
 * EIP-712 domain version 2, and the market's neg-risk flag. Paper mode records
 * a simulated fill so the rest of the state machine can run without keys.
 */
export async function placeOutcomeBuy(request: BuyRequest): Promise<{ orderId: string }> {
  if (config.executionMode !== "live") {
    return { orderId: `paper-${request.conditionId.slice(0, 12)}` };
  }
  assertLiveConfig();

  const specifier = "@polymarket/clob-client-v2";
  const clob = (await import(specifier)) as {
    ClobClient: new (args: {
      host: string;
      chain: number;
      signer: unknown;
    }) => {
      createOrDeriveApiKey: () => Promise<unknown>;
      createAndPostMarketOrder?: (
        order: {
          tokenID: string;
          amount: number;
          side: string;
          orderType: string;
        },
        options: { negRisk: boolean },
      ) => Promise<{ orderID?: string; orderId?: string }>;
      createAndPostOrder?: (
        order: Record<string, unknown>,
        options: { negRisk: boolean },
      ) => Promise<{ orderID?: string; orderId?: string }>;
    };
    Side: { BUY: string };
    OrderType: { FOK: string };
  };
  const { privateKeyToAccount } = await import("viem/accounts");
  const account = privateKeyToAccount(config.polygonPrivateKey as `0x${string}`);
  const client = new clob.ClobClient({
    host: config.clobUrl,
    chain: 137,
    signer: account,
  });
  await client.createOrDeriveApiKey();

  const order = {
    tokenID: request.tokenId,
    amount: request.usdcAmount,
    side: clob.Side.BUY,
    orderType: clob.OrderType.FOK,
  };
  const posted = client.createAndPostMarketOrder
    ? await client.createAndPostMarketOrder(order, { negRisk: request.negRisk })
    : await client.createAndPostOrder?.(order, { negRisk: request.negRisk });
  if (!posted) {
    throw new Error("CLOB client has no market-order method");
  }
  return { orderId: posted.orderID ?? posted.orderId ?? "submitted" };
}
