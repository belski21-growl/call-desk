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
}

export interface TokenMetadata {
  ticker: string;
  name: string;
  tokenAddress: string;
  image?: string;
  prospectusUrl?: string;
  description?: string;
}

const COINBASE_API_BASE = 'https://api.coinbase.com/v1/tokenized-stocks';
// This API serves Base tokenized stocks only: GET /chains lists only 8453,
// and every token address is a B20 precompile address on Base.
const BASE_CHAIN_ID = 8453;

async function fetchJson<T>(url: string): Promise<T> {
  // Egress proxy ke API ini kadang nutup socket di tengah jalan (UND_ERR_SOCKET,
  // terbukti 6 Des 2026: endpoint yang sama gagal di satu percobaan lalu lolos
  // di percobaan berikut). Retry hanya untuk error transport (fetch throw),
  // BUKAN untuk status HTTP error (404 dll. langsung throw, tanpa retry).
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) {
        throw new Error(`Coinbase API error: ${response.status} ${response.statusText} for ${url}`);
      }
      return response.json() as Promise<T>;
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('Coinbase API error:')) throw e;
      lastError = e;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  throw lastError;
}

interface RawToken {
  contract_address: string;
  symbol: string;
  name: string;
  decimals: number | string;
}

export async function fetchTokenList(): Promise<TokenizedStock[]> {
  const all: TokenizedStock[] = [];
  let pageToken: string | undefined;
  do {
    const url = pageToken
      ? `${COINBASE_API_BASE}?page_token=${encodeURIComponent(pageToken)}`
      : COINBASE_API_BASE;
    const data = await fetchJson<{ tokens: RawToken[]; next_page_token?: string }>(url);
    for (const t of data.tokens ?? []) {
      all.push({
        ticker: t.symbol,
        name: t.name,
        tokenAddress: t.contract_address,
        chainId: BASE_CHAIN_ID,
        decimals: Number(t.decimals),
      });
    }
    pageToken = data.next_page_token || undefined;
  } while (pageToken);
  return all;
}

export async function fetchNavFeeds(): Promise<NavFeed[]> {
  const data = await fetchJson<{
    nav_feeds: { contract_address: string; nav_feed_address: string }[];
  }>(`${COINBASE_API_BASE}/nav-feeds`);
  const tokens = await fetchTokenList();
  const tickerByAddress = new Map(
    tokens.map((t) => [t.tokenAddress.toLowerCase(), t.ticker]),
  );
  return (data.nav_feeds ?? []).map((f) => ({
    ticker: tickerByAddress.get(f.contract_address.toLowerCase()) ?? 'UNKNOWN',
    tokenAddress: f.contract_address,
    feedAddress: f.nav_feed_address,
    chainId: BASE_CHAIN_ID,
  }));
}

export async function fetchTotalSupply(tokenAddress: string): Promise<TotalSupply> {
  const total = await fetchJson<number>(
    `${COINBASE_API_BASE}/total-supply/${tokenAddress.toLowerCase()}`,
  );
  return { tokenAddress, totalSupply: String(total) };
}

export async function fetchTokenMetadata(ticker: string): Promise<TokenMetadata> {
  const data = await fetchJson<{
    contract_address: string;
    name: string;
    symbol: string;
    image?: string;
    prospectus_url?: string;
    description?: string;
  }>(`${COINBASE_API_BASE}/metadata/${ticker.toUpperCase()}`);
  return {
    ticker: data.symbol,
    name: data.name,
    tokenAddress: data.contract_address,
    image: data.image,
    prospectusUrl: data.prospectus_url,
    description: data.description,
  };
}

export async function fetchChains(): Promise<number[]> {
  const data = await fetchJson<{ chains: { chain_id: string | number }[] }>(
    `${COINBASE_API_BASE}/chains`,
  );
  return (data.chains ?? []).map((c) => Number(c.chain_id));
}
