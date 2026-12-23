import { Dependencies, FetchOptions, SimpleAdapter } from "../../adapters/types";
import { CHAIN } from "../../helpers/chains";
import { APP_FEES, VOLUME_REFERRALS, fetchRheaCrossChain } from "../../helpers/rhea-cross-chain";

// Fees on swaps and bridges only. Cross-chain deposits into other RHEA products pay the same app fee to the same
// accounts; to count those fees here too, add their referrals:
// '1click-rhea_lending', '1click-rhea_crosschain_lending', '1click-rhea_perps', '1click-rhea_prediction', '1click-rhea_worldcup'
const FEE_REFERRALS = [...VOLUME_REFERRALS];

const fetch = async (options: FetchOptions) => {
  const { dailyFees } = await fetchRheaCrossChain(options, { feeReferrals: FEE_REFERRALS });
  return { dailyFees, dailyRevenue: dailyFees.clone(), dailyProtocolRevenue: dailyFees.clone() };
};

const adapter: SimpleAdapter = {
  version: 1,
  fetch,
  chains: [CHAIN.NEAR],
  start: '2025-12-03', // first fee paid to a RHEA account; earlier swaps were fee-free
  dependencies: [Dependencies.DUNE],
  doublecounted: true, // near-intents counts every integrator's app fees in its gross fees
  methodology: {
    Fees: 'App fees users pay on RHEA cross-chain swaps and bridges routed through NEAR Intents (1Click).',
    Revenue: 'All NEAR Intents app fees, kept by RHEA.',
    ProtocolRevenue: "All NEAR Intents app fees, paid to RHEA's fee accounts (rhea-ccdfm.sputnik-dao.near, crosschaindexfee.near, rbf.rhealab.near, ndf.rhealab.near).",
  },
  breakdownMethodology: {
    Fees: { [APP_FEES]: 'App fees users pay on RHEA cross-chain swaps and bridges routed through NEAR Intents (1Click).' },
    Revenue: { [APP_FEES]: 'All NEAR Intents app fees, kept by RHEA.' },
    ProtocolRevenue: { [APP_FEES]: "All NEAR Intents app fees, paid to RHEA's fee accounts." },
  },
};

export default adapter;
