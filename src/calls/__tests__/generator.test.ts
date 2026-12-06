import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateCall } from '../generator.js';
import { Signer } from '../signer.js';
import { VERIFIED_FEEDS, VerifiedTicker } from '../../clients/chainlink.js';
import { Call } from '../schema.js';

vi.mock('../../llm.js', () => ({
  generateReasoning: vi.fn().mockResolvedValue({
    reasoning: 'STUB: AAPLc NAV at issue: 346.13. DexScreener price: unknown. 24h volume: unknown. Stub reasoning.',
    direction: 'UP',
    confidence: 0.55
  })
}));

vi.mock('../../clients/chainlink.js', async () => {
  const actual = await vi.importActual('../../clients/chainlink.js');
  return {
    ...actual,
    fetchNav: vi.fn().mockResolvedValue({
      answer: 346.13,
      updatedAt: Math.floor(Date.now() / 1000),
      roundId: 123n,
      // AAPLc Chainlink NAV feed (verified address; factory cannot reference imports)
      feedAddress: '0x787f13dEa48Db0897CbCDD985de77809D837F988'
    }),
    VERIFIED_FEEDS: actual.VERIFIED_FEEDS
  };
});

vi.mock('../../clients/dexscreener.js', () => ({
  fetchTokenData: vi.fn().mockResolvedValue({
    pairs: [],
    bestPair: null,
    priceUsd: null,
    volume24h: 0,
    liquidityUsd: 0
  })
}));

describe('generator', () => {
  let signer: Signer;
  
  beforeEach(() => {
    signer = Signer.generate();
  });
  
  it('generates a valid call with stub LLM', async () => {
    const call = await generateCall({ ticker: 'AAPLc', signer });
    
    expect(call.id).toMatch(/^AAPLc-\d{8}$/);
    expect(call.ticker).toBe('AAPLc');
    expect(call.tokenAddress).toBe(VERIFIED_FEEDS.AAPLc.tokenAddress);
    expect(call.feedAddress).toBe(VERIFIED_FEEDS.AAPLc.feedAddress);
    expect(['UP', 'DOWN']).toContain(call.direction);
    expect(call.navAtIssue).toBe(346.13);
    expect(call.horizonHours).toBe(24);
    expect(call.confidence).toBeGreaterThanOrEqual(0);
    expect(call.confidence).toBeLessThanOrEqual(1);
    expect(call.reasoning).toContain('STUB');
    expect(call.signature).toMatch(/^0x[a-fA-F0-9]+$/);
    expect(call.isExample).toBeUndefined();
  });
  
  it('includes correct issuedAt timestamp', async () => {
    const before = new Date();
    const call = await generateCall({ ticker: 'NVDAc', signer });
    const after = new Date();
    
    const issuedAt = new Date(call.issuedAt);
    expect(issuedAt.getTime()).toBeGreaterThanOrEqual(before.getTime() - 1000);
    expect(issuedAt.getTime()).toBeLessThanOrEqual(after.getTime() + 1000);
  });
  
  it('uses custom issuedAt when provided', async () => {
    const customTime = new Date('2026-12-04T12:00:00.000Z');
    const call = await generateCall({ ticker: 'METAc', signer, issuedAt: customTime });
    
    expect(call.issuedAt).toBe(customTime.toISOString());
    expect(call.id).toBe('METAc-20261204');
  });
  
  it('signature verifies against signer address', async () => {
    const call = await generateCall({ ticker: 'GOOGLc', signer });
    
    const message = JSON.stringify({
      id: call.id,
      ticker: call.ticker,
      direction: call.direction,
      issuedAt: call.issuedAt,
      navAtIssue: call.navAtIssue
    });
    
    const isValid = await Signer.verify(message, call.signature, signer.address);
    expect(isValid).toBe(true);
  });
  
  it('generates calls for all four tickers', async () => {
    const tickers: VerifiedTicker[] = ['AAPLc', 'NVDAc', 'METAc', 'GOOGLc'];
    
    for (const ticker of tickers) {
      const call = await generateCall({ ticker, signer });
      expect(call.ticker).toBe(ticker);
      expect(call.tokenAddress).toBe(VERIFIED_FEEDS[ticker].tokenAddress);
      expect(call.feedAddress).toBe(VERIFIED_FEEDS[ticker].feedAddress);
    }
  });
});
