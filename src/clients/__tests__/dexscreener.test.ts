import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { fetchTokenData } from '../dexscreener.js';

global.fetch = vi.fn();

describe('dexscreener client', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });
  
  it('fetchTokenData returns parsed data with best pair', async () => {
    const mockPairs = [
      {
        chainId: '8453',
        dexId: 'uniswap',
        url: 'https://dexscreener.com/...',
        pairAddress: '0xpair1',
        baseToken: { address: '0x123', name: 'AAPLc', symbol: 'AAPLc' },
        quoteToken: { address: '0x456', name: 'USDC', symbol: 'USDC' },
        priceNative: '0.001',
        priceUsd: '346.50',
        volume: { h24: 100000, h6: 25000, h1: 5000, m5: 1000 },
        liquidity: { usd: 500000, base: 1000, quote: 346500 },
        fdv: 10000000,
        marketCap: 5000000,
        pairCreatedAt: 1733337600000
      },
      {
        chainId: '8453',
        dexId: 'aerodrome',
        url: 'https://dexscreener.com/...',
        pairAddress: '0xpair2',
        baseToken: { address: '0x123', name: 'AAPLc', symbol: 'AAPLc' },
        quoteToken: { address: '0x456', name: 'USDC', symbol: 'USDC' },
        priceNative: '0.001',
        priceUsd: '346.30',
        volume: { h24: 50000, h6: 10000, h1: 2000, m5: 500 },
        liquidity: { usd: 200000, base: 500, quote: 173150 },
        fdv: 5000000,
        marketCap: 2500000,
        pairCreatedAt: 1733337600000
      }
    ];
    
    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockPairs)
    });
    
    const result = await fetchTokenData('0x123');
    
    expect(result.pairs).toHaveLength(2);
    expect(result.bestPair).not.toBeNull();
    expect(result.bestPair?.pairAddress).toBe('0xpair1');
    expect(result.priceUsd).toBe(346.50);
    expect(result.volume24h).toBe(150000);
    expect(result.liquidityUsd).toBe(700000);
  });
  
  it('handles empty response', async () => {
    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([])
    });
    
    const result = await fetchTokenData('0xnonexistent');
    
    expect(result.pairs).toHaveLength(0);
    expect(result.bestPair).toBeNull();
    expect(result.priceUsd).toBeNull();
    expect(result.volume24h).toBe(0);
    expect(result.liquidityUsd).toBe(0);
  });
  
  it('throws on API error', async () => {
    (global.fetch as Mock).mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error'
    });
    
    await expect(fetchTokenData('0x123')).rejects.toThrow('DexScreener API error: 500 Internal Server Error');
  });
});
