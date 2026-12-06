import { generateReasoning } from '../llm.js';
import { Call, Direction, generateCallId, validateCall } from './schema.js';
import { VERIFIED_FEEDS, VerifiedTicker } from '../clients/chainlink.js';
import { fetchTokenData } from '../clients/dexscreener.js';
import { fetchNav } from '../clients/chainlink.js';
import { Signer } from './signer.js';

export interface GeneratorInput {
  ticker: VerifiedTicker;
  signer: Signer;
  issuedAt?: Date;
}

export async function generateCall(input: GeneratorInput): Promise<Call> {
  const { ticker, signer, issuedAt = new Date() } = input;
  const feedInfo = VERIFIED_FEEDS[ticker];
  
  const [navData, dexData] = await Promise.all([
    fetchNav(feedInfo.feedAddress),
    fetchTokenData(feedInfo.tokenAddress)
  ]);
  
  const llmResult = await generateReasoning(
    ticker,
    navData.answer,
    dexData.priceUsd,
    dexData.volume24h
  );
  
  const call: Call = {
    id: generateCallId(ticker, issuedAt.toISOString()),
    ticker,
    tokenAddress: feedInfo.tokenAddress,
    feedAddress: feedInfo.feedAddress,
    direction: llmResult.direction,
    issuedAt: issuedAt.toISOString(),
    navAtIssue: navData.answer,
    horizonHours: 24,
    confidence: llmResult.confidence,
    reasoning: llmResult.reasoning,
    signature: ''
  };
  
  const message = JSON.stringify({
    id: call.id,
    ticker: call.ticker,
    direction: call.direction,
    issuedAt: call.issuedAt,
    navAtIssue: call.navAtIssue
  });
  
  call.signature = await signer.sign(message);
  
  if (!validateCall(call)) {
    throw new Error('Generated call failed validation');
  }
  
  return call;
}

export async function generateDailyCalls(signer: Signer, issuedAt?: Date): Promise<Call[]> {
  const tickers: VerifiedTicker[] = ['AAPLc', 'NVDAc', 'METAc', 'GOOGLc'];
  const calls: Call[] = [];
  
  for (const ticker of tickers) {
    try {
      const call = await generateCall({ ticker, signer, issuedAt });
      calls.push(call);
    } catch (error) {
      console.error(`Failed to generate call for ${ticker}:`, error);
    }
  }
  
  return calls;
}
