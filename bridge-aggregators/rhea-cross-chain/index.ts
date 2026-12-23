import { Dependencies, FetchOptions, SimpleAdapter } from "../../adapters/types";
import { CHAIN } from "../../helpers/chains";
import { fetchRheaCrossChain } from "../../helpers/rhea-cross-chain";

const fetch = async (options: FetchOptions) => {
  const { dailyBridgeVolume } = await fetchRheaCrossChain(options);
  return { dailyBridgeVolume };
};

const adapter: SimpleAdapter = {
  version: 1,
  fetch,
  chains: [CHAIN.NEAR],
  start: '2025-08-14',
  dependencies: [Dependencies.DUNE],
  methodology: {
    BridgeVolume: 'Value moved in RHEA-tagged NEAR Intents (1Click) transfers that keep the same asset on both sides (e.g. USDC on NEAR to USDC on Base). Swaps between different assets are reported in dexs/rhea-cross-chain.',
  },
};

export default adapter;
