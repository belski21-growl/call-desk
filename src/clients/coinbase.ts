export interface TokenizedStock {
  ticker: string;
  name: string;
  tokenAddress: string;
  chainId: number;
  decimals: number;
}

export interface NavFeed {
  ticker: string;
  tokenAddress: string;
  feedAddress: string;
  chainId: number;
}

export interface TotalSupply {
  tokenAddress: string;
  totalSupply: string;
  lastUpdated: string;
}

export interface TokenMetadata {
  ticker: string;
  name: string;
  tokenAddress: string;
  chainId: number;
  decimals: number;
  navFeedAddress?: string;
  underlyingAsset: string;
  exchange: string;
}

const COINBASE_API_BASE = 'https://api.coinbase.com/v1/tokenized-stocks';

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Coinbase API error: ${response.status} ${response.statusText} for ${url}`);
  }
  return response.json() as Promise<T>;
}

export async function fetchTokenList(): Promise<TokenizedStock[]> {
  const data = await fetchJson<{ data: TokenizedStock[] }>(`${COINBASE_API_BASE}/`);
  return data.data;
}

export async function fetchNavFeeds(): Promise<NavFeed[]> {
  const data = await fetchJson<{ data: NavFeed[] }>(`${COINBASE_API_BASE}/nav-feeds`);
  return data.data;
}

export async function fetchTotalSupply(tokenAddress: string): Promise<TotalSupply> {
  const data = await fetchJson<TotalSupply>(`${COINBASE_API_BASE}/total-supply/${tokenAddress.toLowerCase()}`);
  return data;
}

export async function fetchTokenMetadata(ticker: string): Promise<TokenMetadata> {
  const data = await fetchJson<{ data: TokenMetadata }>(`${COINBASE_API_BASE}/metadata/${ticker.toUpperCase()}`);
  return data.data;
}

export async function fetchChains(): Promise<number[]> {
  const data = await fetchJson<{ data: number[] }>(`${COINBASE_API_BASE}/chains`);
  return data.data;
}
