import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { fetchTokenList, fetchNavFeeds, fetchTotalSupply, fetchTokenMetadata, fetchChains } from '../coinbase.js';

global.fetch = vi.fn();

// Fixtures use the REAL live shapes (verified 6 Des 2026 via curl):
// - token list: { tokens: [{ contract_address, symbol, name, decimals, ... }], next_page_token? }
// - nav feeds: { nav_feeds: [{ contract_address, nav_feed_address }] }
// - total supply: bare number, e.g. 6332.00655128
// - metadata: flat { contract_address, name, symbol, image, prospectus_url, description }
// - chains: { chains: [{ chain_id: "8453", chain: "base", ... }] }

describe('coinbase client', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('fetchTokenList parses response and follows pagination', async () => {
    const page1 = {
      tokens: [
        { contract_address: '0xaaa', symbol: 'AAPLc', name: 'Apple Inc.', decimals: 8 },
        { contract_address: '0xbbb', symbol: 'NVDAc', name: 'NVIDIA Corporation', decimals: 8 },
      ],
      next_page_token: 'tok2',
    };
    const page2 = {
      tokens: [
        { contract_address: '0xccc', symbol: 'METAc', name: 'Meta Platforms, Inc.', decimals: 8 },
      ],
    };

    (global.fetch as Mock)
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(page1) })
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(page2) });

    const result = await fetchTokenList();

    expect(result).toHaveLength(3);
    expect(result[0]!.ticker).toBe('AAPLc');
    expect(result[0]!.tokenAddress).toBe('0xaaa');
    expect(result[0]!.chainId).toBe(8453);
    expect(result[0]!.decimals).toBe(8);
    expect(result[2]!.ticker).toBe('METAc');
    expect((global.fetch as Mock).mock.calls[0]![0]).toBe('https://api.coinbase.com/v1/tokenized-stocks');
    expect((global.fetch as Mock).mock.calls[1]![0]).toBe('https://api.coinbase.com/v1/tokenized-stocks?page_token=tok2');
  });

  it('fetchNavFeeds parses response and joins tickers from the token list', async () => {
    const navFeeds = {
      nav_feeds: [
        { contract_address: '0xaaa', nav_feed_address: '0xfeed1' },
        { contract_address: '0xbbb', nav_feed_address: '0xfeed2' },
      ],
    };
    const tokenPage = {
      tokens: [
        { contract_address: '0xaaa', symbol: 'AAPLc', name: 'Apple Inc.', decimals: 8 },
        { contract_address: '0xbbb', symbol: 'NVDAc', name: 'NVIDIA Corporation', decimals: 8 },
      ],
    };

    (global.fetch as Mock).mockImplementation((url: string) => {
      if (url.includes('/nav-feeds')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(navFeeds) });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve(tokenPage) });
    });

    const result = await fetchNavFeeds();

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ ticker: 'AAPLc', tokenAddress: '0xaaa', feedAddress: '0xfeed1', chainId: 8453 });
    expect(result[1]!.ticker).toBe('NVDAc');
  });

  it('fetchTotalSupply parses a bare number', async () => {
    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(6332.00655128),
    });

    const result = await fetchTotalSupply('0xaaa');

    expect(result).toEqual({ tokenAddress: '0xaaa', totalSupply: '6332.00655128' });
    expect((global.fetch as Mock).mock.calls[0]![0]).toBe(
      'https://api.coinbase.com/v1/tokenized-stocks/total-supply/0xaaa',
    );
  });

  it('fetchTokenMetadata parses a flat object', async () => {
    const mockData = {
      contract_address: '0xaaa',
      name: 'Apple Inc.',
      symbol: 'AAPLc',
      image: 'https://api.coinbase.com/v1/tokenized-stocks/images/AAPLc.png',
      prospectus_url: 'https://api.coinbase.com/v1/tokenized-stocks/prospectus/AAPLc.pdf',
      description: 'About Apple Inc.',
    };

    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockData),
    });

    const result = await fetchTokenMetadata('AAPLc');

    expect(result.ticker).toBe('AAPLc');
    expect(result.tokenAddress).toBe('0xaaa');
    expect(result.prospectusUrl).toBe('https://api.coinbase.com/v1/tokenized-stocks/prospectus/AAPLc.pdf');
  });

  it('fetchChains parses response', async () => {
    const mockData = {
      chains: [
        { chain_id: '8453', chain: 'base', policy_registry_address: '0x8453' },
      ],
    };

    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockData),
    });

    const result = await fetchChains();

    expect(result).toEqual([8453]);
  });

  it('throws on API error without retrying', async () => {
    (global.fetch as Mock).mockResolvedValue({
      ok: false,
      status: 404,
      statusText: 'Not Found',
    });

    await expect(fetchTokenList()).rejects.toThrow('Coinbase API error: 404 Not Found');
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('retries transport failures then succeeds', async () => {
    const page = {
      tokens: [
        { contract_address: '0xaaa', symbol: 'AAPLc', name: 'Apple Inc.', decimals: 8 },
      ],
    };

    (global.fetch as Mock)
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(page) });

    const result = await fetchTokenList();

    expect(result).toHaveLength(1);
    expect(result[0]!.ticker).toBe('AAPLc');
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });
});
