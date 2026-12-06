export interface DexPair {
  chainId: string;
  dexId: string;
  url: string;
  pairAddress: string;
  baseToken: {
    address: string;
    name: string;
    symbol: string;
  };
  quoteToken: {
    address: string;
    name: string;
    symbol: string;
  };
  priceNative: string;
  priceUsd: string;
  volume: {
    h24: number;
    h6: number;
    h1: number;
    m5: number;
  };
  liquidity: {
    usd: number;
    base: number;
    quote: number;
  };
  fdv: number;
  marketCap: number;
  pairCreatedAt: number;
}

export interface TokenData {
  pairs: DexPair[];
  bestPair: DexPair | null;
  priceUsd: number | null;
  volume24h: number;
  liquidityUsd: number;
}

async function fetchJsonWithRetry<T>(url: string): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) {
        throw new Error(`DexScreener API error: ${response.status} ${response.statusText} for ${url}`);
      }
      return response.json() as Promise<T>;
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('DexScreener API error:')) throw e;
      lastError = e;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  throw lastError;
}

export async function fetchTokenData(tokenAddress: string): Promise<TokenData> {
  const url = `https://api.dexscreener.com/tokens/v1/base/${tokenAddress.toLowerCase()}`;
  const pairs = await fetchJsonWithRetry<DexPair[]>(url);
  
  if (!pairs || pairs.length === 0) {
    return {
      pairs: [],
      bestPair: null,
      priceUsd: null,
      volume24h: 0,
      liquidityUsd: 0
    };
  }
  
  const bestPair = pairs.reduce((best, current) => 
    (current.liquidity?.usd || 0) > (best.liquidity?.usd || 0) ? current : best
  );
  
  const totalVolume24h = pairs.reduce((sum, p) => sum + (p.volume?.h24 || 0), 0);
  const totalLiquidityUsd = pairs.reduce((sum, p) => sum + (p.liquidity?.usd || 0), 0);
  
  return {
    pairs,
    bestPair,
    priceUsd: bestPair.priceUsd ? parseFloat(bestPair.priceUsd) : null,
    volume24h: totalVolume24h,
    liquidityUsd: totalLiquidityUsd
  };
}
