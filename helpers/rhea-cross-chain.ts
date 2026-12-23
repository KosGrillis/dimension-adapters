import { formatUnits } from "ethers";
import { FetchOptions } from "../adapters/types";
import { httpGet } from "../utils/fetchURL";
import { getSqlFromFile, queryDuneSql } from "./dune";

// RHEA Cross Chain routes swaps and bridges through NEAR Intents (1Click); RHEA's app tags each intent with a referral,
// which 1Click records on-chain with a '1click-' prefix. SDK defaults: 'rhea'
// (https://github.com/rhea-finance/cross-chain-sdk/blob/main/src/config/config.ts) and 'rhea_crosschain_swap'
// (https://github.com/rhea-finance/crossChain-aggregation-sdk/blob/main/src/api/ApiClient.ts).
// Tags for cross-chain deposits into other RHEA products (1click-rhea_lending, _crosschain_lending, _perps,
// _prediction, _worldcup) are not swap or bridge volume and are left out.
export const VOLUME_REFERRALS = [
  "1click-rhea",
  "1click-rhea_crosschain_swap",
  "1click-rhea_bridge",
  "1click-rhea_btc_bridge",
];

// Accounts that receive RHEA's cross-chain fees (first fee on 2025-12-03):
// - rhea-ccdfm.sputnik-dao.near: DAO whose stated purpose is "rhea crosschain dex fee management"
// - crosschaindexfee.near: receives fees only from RHEA-tagged swaps, created 2026-06-18, the day the SDK made the referral configurable
// - rbf.rhealab.near, ndf.rhealab.near: subaccounts of rhealab.near, which only rhealab.near can create
// 1Click's own platform fee accounts (e.g. 143f2bb4…3cfb31) also appear in these intents; that fee is NEAR Intents', not RHEA's.
const FEE_ACCOUNTS = [
  "rhea-ccdfm.sputnik-dao.near",
  "crosschaindexfee.near",
  "rbf.rhealab.near",
  "ndf.rhealab.near",
];

export const APP_FEES = "NEAR Intents App Fees";

// 1Click lists wrapped and bridged versions of an asset under their own CoinGecko ids
const SAME_ASSET: Record<string, string> = {
  "wrapped-near": "near",
  "wrapped-bitcoin": "bitcoin",
  "coinbase-wrapped-btc": "bitcoin",
  usdt0: "tether",
  usdcx: "usd-coin",
  "usdcx-movement": "usd-coin",
};
const canonicalAsset = (coingeckoId: string) =>
  SAME_ASSET[coingeckoId] ?? coingeckoId;

type IntentsToken = { assetId: string; decimals: number; coingeckoId?: string };
type Row = {
  indexed: boolean;
  kind: "volume" | "fee" | null;
  token: string | null;
  bought_token: string | null;
  amount: string | null;
};

let tokensPromise: Promise<Map<string, IntentsToken>> | undefined;
const getIntentsTokens = () => {
  tokensPromise ??= httpGet("https://1click.chaindefuser.com/v0/tokens")
    .then(
      (tokens: IntentsToken[]) =>
        new Map(tokens.map((token) => [token.assetId, token])),
    )
    .catch((error) => {
      tokensPromise = undefined;
      throw error;
    });
  return tokensPromise;
};

// 'custom:' ids are 1Click's own and have no CoinGecko price
const priceId = (token?: IntentsToken) =>
  token?.coingeckoId && !token.coingeckoId.startsWith("custom:")
    ? token.coingeckoId
    : undefined;

const sqlList = (values: string[]) =>
  values.map((value) => `'${value}'`).join(", ");

export async function fetchRheaCrossChain(
  options: FetchOptions,
  { feeReferrals = VOLUME_REFERRALS } = {},
) {
  const sql = getSqlFromFile("helpers/queries/rhea-cross-chain.sql", {
    day: options.dateString,
    volume_referrals: sqlList(VOLUME_REFERRALS),
    fee_referrals: sqlList(feeReferrals),
    fee_accounts: sqlList(FEE_ACCOUNTS),
    fee_account_filter: FEE_ACCOUNTS.map(
      (account) => `log LIKE '%${account}%'`,
    ).join(" OR "),
  });
  const rows: Row[] = await queryDuneSql(options, sql);
  if (!rows[0]?.indexed)
    throw new Error(
      `RHEA Cross Chain: Dune has not indexed NEAR past ${options.dateString} yet`,
    );

  const dailySwapVolume = options.createBalances();
  const dailyBridgeVolume = options.createBalances();
  const dailyFees = options.createBalances();

  const resultRows = rows.filter((row) => row.kind);
  if (!resultRows.length)
    return { dailySwapVolume, dailyBridgeVolume, dailyFees };

  const tokens = await getIntentsTokens();
  for (const { kind, token, bought_token, amount } of resultRows) {
    const sold = tokens.get(token!);
    const soldPriceId = priceId(sold);
    // Tokens without a CoinGecko id (under 1% of swaps) can't be priced and are skipped
    if (!sold || !soldPriceId) continue;
    const value = Number(formatUnits(amount!, sold.decimals));

    if (kind === "fee") {
      dailyFees.addCGToken(soldPriceId, value, APP_FEES);
      continue;
    }
    // Same asset on both sides (e.g. USDC on NEAR -> USDC on Base) is a bridge; anything else is a swap
    const boughtId = bought_token
      ? tokens.get(bought_token)?.coingeckoId
      : undefined;
    const isBridge =
      !!boughtId && canonicalAsset(boughtId) === canonicalAsset(soldPriceId);
    (isBridge ? dailyBridgeVolume : dailySwapVolume).addCGToken(
      soldPriceId,
      value,
    );
  }

  return { dailySwapVolume, dailyBridgeVolume, dailyFees };
}
