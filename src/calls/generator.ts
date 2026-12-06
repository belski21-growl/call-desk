import { generateReasoning, GenerateReasoningOptions } from '../llm.js';
import { Call, Direction, generateCallId, validateCall } from './schema.js';
import { VERIFIED_FEEDS, VerifiedTicker } from '../clients/chainlink.js';
import { fetchTokenData } from '../clients/dexscreener.js';
import { fetchNav } from '../clients/chainlink.js';
import { Signer } from './signer.js';

export interface GeneratorInput {
  ticker: VerifiedTicker;
  signer: Signer;
  issuedAt?: Date;
  strict?: boolean;
}

export async function generateCall(input: GeneratorInput): Promise<Call> {
  const { ticker, signer, issuedAt = new Date(), strict = false } = input;
  const feedInfo = VERIFIED_FEEDS[ticker];
  
  const [navData, dexData] = await Promise.all([
    fetchNav(feedInfo.feedAddress),
    fetchTokenData(feedInfo.tokenAddress)
  ]);
  
  const llmResult = await generateReasoning(
    ticker,
    navData.answer,
    dexData.priceUsd,
    dexData.volume24h,
    { strict }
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

export async function generateDailyCalls(signer: Signer, issuedAt?: Date, strict?: boolean, tickers?: VerifiedTicker[]): Promise<Call[]> {
  const universe: VerifiedTicker[] = tickers ?? ['AAPLc', 'NVDAc', 'METAc', 'GOOGLc'];
  const calls: Call[] = [];
  const errors: Array<{ ticker: VerifiedTicker; error: Error }> = [];
  
  for (const ticker of universe) {
    try {
      const call = await generateCall({ ticker, signer, issuedAt, strict });
      calls.push(call);
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      console.error(`Failed to generate call for ${ticker}:`, err);
      errors.push({ ticker, error: err });
    }
  }
  
  if (strict && calls.length === 0 && errors.length > 0) {
    throw new Error(`All tickers failed in strict mode: ${errors.map(e => `${e.ticker}: ${e.error.message}`).join('; ')}`);
  }
  
  return calls;
}
