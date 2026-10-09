import { config, assertLiveConfig } from "../config";
import { polygonClients } from "./polygon";

/** The market refused a fill-or-kill order. Nothing was spent, so the line can be tried again. */
export class OrderKilledError extends Error {}

export type BuyRequest = {
  conditionId: string;
  tokenId: string;
  negRisk: boolean;
  usdcAmount: number;
  /** The worst price the order may fill at; above it the order is killed. */
  limitPrice: number;
};

type ApiKeyCreds = { key: string; secret: string; passphrase: string };

/** The slice of `@polymarket/clob-client-v2` (1.2) the keeper uses. */
type ClobClient = {
  createOrDeriveApiKey(): Promise<ApiKeyCreds>;
  getTickSize(tokenID: string): Promise<string>;
  createAndPostMarketOrder(
    order: { tokenID: string; amount: number; side: string; price?: number },
    options: { tickSize: string; negRisk: boolean },
    orderType: string,
  ): Promise<{ success: boolean; errorMsg: string; orderID: string; status: string }>;
};
type ClobModule = {
  ClobClient: new (options: {
    host: string;
    chain: number;
    signer: unknown;
    creds?: ApiKeyCreds;
    signatureType?: number;
    funderAddress?: string;
    throwOnError?: boolean;
  }) => ClobClient;
  Side: { BUY: string };
  OrderType: { FOK: string };
};

/** Orders are signed by the keeper's own key and paid from that same wallet. */
const SIGNATURE_TYPE_EOA = 0;

let session: Promise<{ client: ClobClient; clob: ClobModule }> | null = null;

/**
 * An authenticated CLOB V2 client: the wallet signs once to derive API
 * credentials, then a second client trades with them. The package is imported
 * on demand so paper mode never needs it installed.
 */
function clobSession(): Promise<{ client: ClobClient; clob: ClobModule }> {
  session ??= (async () => {
    const specifier = "@polymarket/clob-client-v2";
    const clob = (await import(specifier)) as ClobModule;
    const { account, wallet } = polygonClients();
    const base = { host: config.clobUrl, chain: 137, signer: wallet };
    const creds = await new clob.ClobClient(base).createOrDeriveApiKey();
    const client = new clob.ClobClient({
      ...base,
      creds,
      signatureType: SIGNATURE_TYPE_EOA,
      funderAddress: account.address,
      throwOnError: true,
    });
    return { client, clob };
  })().catch((error: unknown) => {
    session = null;
    throw error;
  });
  return session;
}

/**
 * Buy an outcome with a fill-or-kill market order capped at `limitPrice`: it
 * fills in full right away at or under that price, or spends nothing. A
 * killed order comes back as an unsuccessful response, not an exception, so
 * it's turned into one here.
 */
export async function placeOutcomeBuy(request: BuyRequest): Promise<{ orderId: string }> {
  assertLiveConfig();
  const { client, clob } = await clobSession();
  const tickSize = await client.getTickSize(request.tokenId);
  const response = await client.createAndPostMarketOrder(
    { tokenID: request.tokenId, amount: request.usdcAmount, side: clob.Side.BUY, price: request.limitPrice },
    { tickSize, negRisk: request.negRisk },
    clob.OrderType.FOK,
  );
  if (!response.success) {
    throw new OrderKilledError(`order for ${request.tokenId} didn't fill: ${response.errorMsg || response.status || "no reason given"}`);
  }
  // Accepted without an id: it may have matched, so this isn't a kill. The line stays marked for the wallet check.
  if (!response.orderID) throw new Error(`order for ${request.tokenId} was accepted without an id`);
  return { orderId: response.orderID };
}
