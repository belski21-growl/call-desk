import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateCall, generateDailyCalls } from '../generator.js';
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
  
  it('forwards strict option to generateReasoning', async () => {
    const { generateReasoning } = await import('../../llm.js');
    const mockGenerateReasoning = vi.mocked(generateReasoning);
    mockGenerateReasoning.mockClear();
    
    await generateCall({ ticker: 'AAPLc', signer, strict: true });
    
    expect(mockGenerateReasoning).toHaveBeenCalledWith(
      'AAPLc',
      346.13,
      null,
      0,
      { strict: true }
    );
  });
  
  it('generateDailyCalls forwards strict option', async () => {
    const { generateReasoning } = await import('../../llm.js');
    const mockGenerateReasoning = vi.mocked(generateReasoning);
    mockGenerateReasoning.mockClear();
    mockGenerateReasoning.mockResolvedValue({
      reasoning: 'STUB', direction: 'UP', confidence: 0.5
    });
    
    await generateDailyCalls(signer, new Date(), true);
    
    // Check that at least one call was made with strict: true
    const callsWithStrictTrue = mockGenerateReasoning.mock.calls.filter(
      call => call[4] && call[4].strict === true
    );
    expect(callsWithStrictTrue.length).toBeGreaterThan(0);
  });
  
  it('generateDailyCalls throws in strict mode when all tickers fail', async () => {
    const { generateReasoning } = await import('../../llm.js');
    const mockGenerateReasoning = vi.mocked(generateReasoning);
    mockGenerateReasoning.mockRejectedValue(new Error('LLM failed'));
    
    await expect(generateDailyCalls(signer, new Date(), true))
      .rejects.toThrow('All tickers failed in strict mode');
  });
  
  it('generateDailyCalls only generates for the tickers passed in', async () => {
    const { generateReasoning } = await import('../../llm.js');
    const mockGenerateReasoning = vi.mocked(generateReasoning);
    mockGenerateReasoning.mockClear();
    mockGenerateReasoning.mockResolvedValue({
      reasoning: 'OK', direction: 'UP', confidence: 0.5
    });

    const calls = await generateDailyCalls(signer, new Date(), false, ['AAPLc', 'METAc']);

    expect(calls).toHaveLength(2);
    expect(calls.map(c => c.ticker).sort()).toEqual(['AAPLc', 'METAc']);
  });

  it('generateDailyCalls returns successful calls in non-strict mode even if some fail', async () => {
    const { generateReasoning } = await import('../../llm.js');
    const mockGenerateReasoning = vi.mocked(generateReasoning);
    mockGenerateReasoning
      .mockRejectedValueOnce(new Error('LLM failed'))
      .mockResolvedValue({
        reasoning: 'OK', direction: 'UP', confidence: 0.5
      });
    
    const calls = await generateDailyCalls(signer, new Date(), false);
    
    expect(calls.length).toBeGreaterThanOrEqual(1);
  });
});
