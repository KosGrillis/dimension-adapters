import { Dependencies, FetchOptions, SimpleAdapter } from "../../adapters/types";
import { CHAIN } from "../../helpers/chains";
import { fetchRheaCrossChain } from "../../helpers/rhea-cross-chain";

const fetch = async (options: FetchOptions) => {
  const { dailySwapVolume } = await fetchRheaCrossChain(options);
  return { dailyVolume: dailySwapVolume };
};

const adapter: SimpleAdapter = {
  version: 1,
  fetch,
  chains: [CHAIN.NEAR],
  start: '2025-08-14',
  dependencies: [Dependencies.DUNE],
  doublecounted: true, // near-intents counts every 1Click swap
  methodology: {
    Volume: 'Value sold in RHEA-tagged NEAR Intents (1Click) swaps between different assets. Same-asset transfers between chains are bridge volume and are reported in bridge-aggregators/rhea-cross-chain.',
  },
};

export default adapter;
