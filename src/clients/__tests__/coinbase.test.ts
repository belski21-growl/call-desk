import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { fetchTokenList, fetchNavFeeds, fetchTotalSupply, fetchTokenMetadata, fetchChains } from '../coinbase.js';

global.fetch = vi.fn();

describe('coinbase client', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });
  
  it('fetchTokenList parses response', async () => {
    const mockData = {
      data: [
        { ticker: 'AAPLc', name: 'Apple Tokenized Stock', tokenAddress: '0x123', chainId: 8453, decimals: 18 },
        { ticker: 'NVDAc', name: 'NVIDIA Tokenized Stock', tokenAddress: '0x456', chainId: 8453, decimals: 18 }
      ]
    };
    
    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockData)
    });
    
    const result = await fetchTokenList();
    
    expect(result).toHaveLength(2);
    expect(result[0]!.ticker).toBe('AAPLc');
    expect(global.fetch).toHaveBeenCalledWith('https://api.coinbase.com/v1/tokenized-stocks/');
  });
  
  it('fetchNavFeeds parses response', async () => {
    const mockData = {
      data: [
        { ticker: 'AAPLc', tokenAddress: '0x123', feedAddress: '0xabc', chainId: 8453 },
        { ticker: 'NVDAc', tokenAddress: '0x456', feedAddress: '0xdef', chainId: 8453 }
      ]
    };
    
    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockData)
    });
    
    const result = await fetchNavFeeds();
    
    expect(result).toHaveLength(2);
    expect(result[0]!.feedAddress).toBe('0xabc');
  });
  
  it('fetchTotalSupply parses response', async () => {
    const mockData = {
      tokenAddress: '0x123',
      totalSupply: '1000000000000000000000',
      lastUpdated: '2026-12-04T12:00:00.000Z'
    };
    
    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockData)
    });
    
    const result = await fetchTotalSupply('0x123');
    
    expect(result.totalSupply).toBe('1000000000000000000000');
  });
  
  it('fetchTokenMetadata parses response', async () => {
    const mockData = {
      data: {
        ticker: 'AAPLc',
        name: 'Apple Tokenized Stock',
        tokenAddress: '0x123',
        chainId: 8453,
        decimals: 18,
        navFeedAddress: '0xabc',
        underlyingAsset: 'AAPL',
        exchange: 'NASDAQ'
      }
    };
    
    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockData)
    });
    
    const result = await fetchTokenMetadata('AAPLc');
    
    expect(result.ticker).toBe('AAPLc');
    expect(result.navFeedAddress).toBe('0xabc');
  });
  
  it('fetchChains parses response', async () => {
    const mockData = { data: [8453, 1, 137] };
    
    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockData)
    });
    
    const result = await fetchChains();
    
    expect(result).toEqual([8453, 1, 137]);
  });
  
  it('throws on API error', async () => {
    (global.fetch as Mock).mockResolvedValue({
      ok: false,
      status: 404,
      statusText: 'Not Found'
    });
    
    await expect(fetchTokenList()).rejects.toThrow('Coinbase API error: 404 Not Found');
  });
});
