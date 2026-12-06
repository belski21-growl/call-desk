# Base Stocks Call Desk

An agent that publishes price CALLs (UP/DOWN, 24h horizon) for Coinbase tokenized stocks on Base chain (8453), scored against Chainlink NAV feeds. All data is public and verifiable.

## Research Only

This project is for research purposes only. It does not constitute trading advice, financial advice, or an offer to buy or sell any security or token.

## Setup

```bash
npm install
cp .env.example .env
# Edit .env with your values (RPC_URL, LLM_API_KEY optional)
```

## Scripts

- `npm test` - Run unit tests (vitest)
- `npm run build` - Compile TypeScript
- `npm run live:e2e` - Live read-only E2E test against Base mainnet
- `npm run feed:build` - Generate static public feed to `public/`

## How Chainlink is Used

Chainlink V3 Aggregator contracts provide the NAV (Net Asset Value) feeds for Coinbase tokenized stocks. Each feed exposes `latestRoundData()` returning:
- `answer`: NAV with 8 decimals (total-return value)
- `updatedAt`: Unix timestamp of the update
- `roundId`: Monotonically increasing round identifier

Feeds update 24/5 with 0.5% deviation threshold or 24h heartbeat. Outside market hours, NAV holds the last value, so staleness detection (comparing `updatedAt`) is critical for resolution.

Verified feeds (4 of 14 total):
- AAPLc: 0x787f13dEa48Db0897CbCDD985de77809D837F988
- NVDAc: 0x04689a41629776563E6822F76f2e57D148d28513
- METAc: 0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D
- GOOGLc: 0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2

## How Base is Used

Base (chain ID 8453) is the settlement layer for Coinbase tokenized stocks. The project uses:
- Public RPC: `https://mainnet.base.org` (read-only)
- Policy Registry: 0x8453000000000000000000000000000000000002
- Supply Manager: 0xD1Ca4dAcdf3231011D175351f1f02D15C7c5664C
- Factory: 0x4bA3E29E254F25E94E61C4c9d67b37027331534D
- Oracle Registry: 0x3f3E8cf41cdd3b1D118c16471aB0113DfDDd5CaD

All blockchain interactions are read-only `eth_call` via viem. No transactions are sent.

## Public Feed

The static site in `public/` includes:
- `index.html` - Dashboard with scoreboard and all calls
- `stocks/{ticker}.html` - Per-stock call history with Basescan evidence links
- `methodology.html` - Full resolution rules and data sources
- `calls.json` - Machine-readable call data with resolutions

Example calls are clearly marked `EXAMPLE` and are not real predictions.

## Resolution Rules

1. Resolution NAV = first FRESH Chainlink reading at or after `issuedAt + 24h`
2. FRESH = `updatedAt` strictly greater than the reading at issue
3. Correct if `sign(resolutionNav - navAtIssue) == direction`
4. Push if `resolutionNav == navAtIssue` (zero change)
5. Open if no fresh NAV by `issuedAt + 24h`, remains open through `issuedAt + 48h` grace period
6. Void if still no fresh NAV by `issuedAt + 72h`

## Architecture

```
src/
  clients/
    coinbase.ts       - Coinbase Tokenized Stocks API
    dexscreener.ts    - DexScreener API
    chainlink.ts      - Chainlink NAV feeds via viem
  calls/
    schema.ts         - Call type and validation
    generator.ts      - Rule-based call generation
    resolution.ts     - Resolution logic
    signer.ts         - EIP-191 sign/verify
  llm.ts              - LLM client with stub fallback
  feed/
    scoreboard.ts     - Win/loss/push statistics
    build.ts          - Static site generator
scripts/
  live-e2e.ts         - Live read-only verification
```

## License

MIT
