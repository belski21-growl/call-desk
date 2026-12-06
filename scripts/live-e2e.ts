import { fetchTokenList, fetchNavFeeds } from '../src/clients/coinbase.js';
import { fetchTokenData } from '../src/clients/dexscreener.js';
import { fetchAllVerifiedNavs, VERIFIED_FEEDS, VerifiedTicker } from '../src/clients/chainlink.js';

async function main() {
  console.log('=== Live E2E Test ===\n');
  
  console.log('1. Fetching Coinbase token list...');
  const tokens = await fetchTokenList();
  console.log(`   Found ${tokens.length} tokenized stocks`);
  const baseTokens = tokens.filter(t => t.chainId === 8453);
  console.log(`   ${baseTokens.length} on Base (chain 8453)`);
  
  console.log('\n2. Fetching NAV feeds from Coinbase...');
  const navFeeds = await fetchNavFeeds();
  console.log(`   Found ${navFeeds.length} tokens with NAV feeds`);
  const baseNavFeeds = navFeeds.filter(f => f.chainId === 8453);
  console.log(`   ${baseNavFeeds.length} on Base (chain 8453)`);
  
  console.log('\n3. Fetching live NAV from Chainlink feeds (4 verified)...');
  const navs = await fetchAllVerifiedNavs();
  
  console.log('\n   NAV Values:');
  for (const ticker of ['AAPLc', 'NVDAc', 'METAc', 'GOOGLc'] as VerifiedTicker[]) {
    const nav = navs[ticker];
    const verified = VERIFIED_FEEDS[ticker].navAtVerification;
    console.log(`   ${ticker}: ${nav.answer.toFixed(2)} (feed: ${nav.feedAddress}, round: ${nav.roundId}, updated: ${new Date(nav.updatedAt * 1000).toISOString()})`);
    console.log(`      Verified reference: ${verified}`);
  }
  
  console.log('\n4. Fetching DexScreener data for AAPLc...');
  const aaplcData = await fetchTokenData(VERIFIED_FEEDS.AAPLc.tokenAddress);
  console.log(`   Price: $${aaplcData.priceUsd?.toFixed(4) ?? 'N/A'}`);
  console.log(`   24h Volume: $${aaplcData.volume24h.toLocaleString()}`);
  console.log(`   Liquidity: $${aaplcData.liquidityUsd.toLocaleString()}`);
  console.log(`   Pairs found: ${aaplcData.pairs.length}`);
  
  console.log('\n=== All checks passed ===');
  process.exit(0);
}

main().catch(error => {
  console.error('\n=== E2E Test Failed ===');
  console.error(error);
  process.exit(1);
});
