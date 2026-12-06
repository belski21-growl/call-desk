import { createPublicClient, http, parseAbi, Address } from 'viem';
import { base } from 'viem/chains';

export interface NavData {
  answer: number;
  updatedAt: number;
  roundId: bigint;
  feedAddress: Address;
}

const RPC_URL = process.env.RPC_URL || 'https://mainnet.base.org';

// viem http transport supports a `timeout` option (ms). Default is 10_000.
// We set 30_000 (30s) to match the fetch timeout policy used elsewhere.
const client = createPublicClient({
  chain: base,
  transport: http(RPC_URL, { timeout: 30000 })
});

const AGGREGATOR_ABI = parseAbi([
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)'
]);

export const VERIFIED_FEEDS = {
  AAPLc: {
    tokenAddress: '0xb200000000000000000000C2e324d24d7eEcd1fb' as Address,
    feedAddress: '0x787f13dEa48Db0897CbCDD985de77809D837F988' as Address,
    navAtVerification: 346.13,
    verifiedAt: '2026-12-04T18:49:11Z'
  },
  NVDAc: {
    tokenAddress: '0xb20000000000000000000078ee7ce2fE4908108C' as Address,
    feedAddress: '0x04689a41629776563E6822F76f2e57D148d28513' as Address,
    navAtVerification: 134.08,
    verifiedAt: '2026-12-04T23:01:48Z'
  },
  METAc: {
    tokenAddress: '0xb2000000000000000000008bC8786B856E61707C' as Address,
    feedAddress: '0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D' as Address,
    navAtVerification: 617.81,
    verifiedAt: '2026-12-05T00:16:36Z'
  },
  GOOGLc: {
    tokenAddress: '0xb2000000000000000000002D0BA3164cc74f58B7' as Address,
    feedAddress: '0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2' as Address,
    navAtVerification: 282.32,
    verifiedAt: '2026-12-04T23:08:05Z'
  }
} as const;

export type VerifiedTicker = keyof typeof VERIFIED_FEEDS;

export async function fetchNav(feedAddress: Address): Promise<NavData> {
  const result = await client.readContract({
    address: feedAddress,
    abi: AGGREGATOR_ABI,
    functionName: 'latestRoundData'
  });
  
  const [roundId, answer, , updatedAt] = result;
  
  return {
    answer: Number(answer) / 1e8,
    updatedAt: Number(updatedAt),
    roundId,
    feedAddress
  };
}

export async function fetchAllVerifiedNavs(): Promise<Record<VerifiedTicker, NavData>> {
  const results: Partial<Record<VerifiedTicker, NavData>> = {};
  
  for (const [ticker, info] of Object.entries(VERIFIED_FEEDS)) {
    try {
      results[ticker as VerifiedTicker] = await fetchNav(info.feedAddress);
    } catch (error) {
      console.error(`Failed to fetch NAV for ${ticker}:`, error);
      throw error;
    }
  }
  
  return results as Record<VerifiedTicker, NavData>;
}
