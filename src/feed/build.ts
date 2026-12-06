import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { Call, generateCallId } from '../calls/schema.js';
import { ResolutionResult, ResolutionStatus, navDataToReading, resolveCall } from '../calls/resolution.js';
import { VERIFIED_FEEDS, VerifiedTicker, fetchAllVerifiedNavs } from '../clients/chainlink.js';
import { calculateScoreboard, ScoreboardStats, CallWithResolution } from './scoreboard.js';
import { Signer } from '../calls/signer.js';

const __dirname = join(fileURLToPath(import.meta.url), '..');
const PROJECT_ROOT = join(__dirname, '..', '..');
const PUBLIC_DIR = join(PROJECT_ROOT, 'public');
const STOCKS_DIR = join(PUBLIC_DIR, 'stocks');

interface StoredCall extends Call {
  resolution?: ResolutionResult;
}

function loadStoredCalls(): StoredCall[] {
  const callsPath = join(PROJECT_ROOT, 'data', 'calls.json');
  if (!existsSync(callsPath)) return [];
  try {
    return JSON.parse(readFileSync(callsPath, 'utf-8'));
  } catch {
    return [];
  }
}

async function createExampleCalls(signer: Signer | null): Promise<Call[]> {
  const now = new Date();

  const example1: Call = {
    id: generateCallId('AAPLc', new Date(now.getTime() - 86400000).toISOString()),
    ticker: 'AAPLc',
    tokenAddress: VERIFIED_FEEDS.AAPLc.tokenAddress,
    feedAddress: VERIFIED_FEEDS.AAPLc.feedAddress,
    direction: 'UP',
    issuedAt: new Date(now.getTime() - 86400000).toISOString(),
    navAtIssue: 340.50,
    horizonHours: 24,
    confidence: 0.65,
    reasoning: 'EXAMPLE CALL - AAPLc NAV at issue: 340.50. DexScreener price: unknown. 24h volume: unknown. This is a labeled example, not a real call.',
    signature: '',
    isExample: true
  };
  
  const example2: Call = {
    id: generateCallId('NVDAc', new Date(now.getTime() - 172800000).toISOString()),
    ticker: 'NVDAc',
    tokenAddress: VERIFIED_FEEDS.NVDAc.tokenAddress,
    feedAddress: VERIFIED_FEEDS.NVDAc.feedAddress,
    direction: 'DOWN',
    issuedAt: new Date(now.getTime() - 172800000).toISOString(),
    navAtIssue: 132.80,
    horizonHours: 24,
    confidence: 0.58,
    reasoning: 'EXAMPLE CALL - NVDAc NAV at issue: 132.80. DexScreener price: unknown. 24h volume: unknown. This is a labeled example, not a real call.',
    signature: '',
    isExample: true
  };
  
  const examples = [example1, example2];
  if (signer) {
    for (const call of examples) {
      const message = JSON.stringify({
        id: call.id,
        ticker: call.ticker,
        direction: call.direction,
        issuedAt: call.issuedAt,
        navAtIssue: call.navAtIssue
      });
      call.signature = await signer.sign(message);
    }
  }
  return examples;
}

async function buildFeed() {
  mkdirSync(PUBLIC_DIR, { recursive: true });
  mkdirSync(STOCKS_DIR, { recursive: true });

  const agentKeyRaw = process.env.AGENT_PRIVATE_KEY;
  let signer: Signer | null = null;
  if (agentKeyRaw) {
    if (!/^0x[0-9a-fA-F]{64}$/.test(agentKeyRaw)) {
      throw new Error('AGENT_PRIVATE_KEY must be a 0x-prefixed 64-hex private key');
    }
    signer = Signer.fromPrivateKey(agentKeyRaw as `0x${string}`);
  }

  const storedCalls = loadStoredCalls();
  const exampleCalls = await createExampleCalls(signer);
  
  const allCalls: CallWithResolution[] = [...exampleCalls, ...storedCalls];
  
  const navReadingsMap = new Map<string, ReturnType<typeof navDataToReading>[]>();
  
  try {
    const currentNavs = await fetchAllVerifiedNavs();
    for (const [ticker, navData] of Object.entries(currentNavs)) {
      const reading = navDataToReading(navData);
      if (!navReadingsMap.has(ticker)) navReadingsMap.set(ticker, []);
      navReadingsMap.get(ticker)!.push(reading);
    }
  } catch (error) {
    console.warn('Could not fetch live NAV data for resolution:', error);
  }
  
  for (const call of allCalls) {
    if (call.isExample) {
      call.resolution = { status: 'OPEN' };
      continue;
    }
    const readings = navReadingsMap.get(call.ticker) || [];
    call.resolution = resolveCall(call, readings);
  }
  
  const scoreboard = calculateScoreboard(allCalls);
  
  writeFileSync(join(PUBLIC_DIR, 'calls.json'), JSON.stringify(allCalls, null, 2));
  
  writeFileSync(join(PUBLIC_DIR, 'index.html'), generateIndexHtml(allCalls, scoreboard));
  writeFileSync(join(PUBLIC_DIR, 'methodology.html'), generateMethodologyHtml());
  
  for (const ticker of ['AAPLc', 'NVDAc', 'METAc', 'GOOGLc'] as VerifiedTicker[]) {
    const tickerCalls = allCalls.filter(c => c.ticker === ticker);
    writeFileSync(join(STOCKS_DIR, `${ticker}.html`), generateStockHtml(ticker, tickerCalls, scoreboard));
  }
  
  console.log('Feed built successfully');
  console.log(`Public directory: ${PUBLIC_DIR}`);
  console.log(`Scoreboard: ${scoreboard.correct}W / ${scoreboard.incorrect}L / ${scoreboard.push}P (${(scoreboard.winRate * 100).toFixed(1)}%)`);
}

function generateIndexHtml(calls: CallWithResolution[], scoreboard: ScoreboardStats): string {
  const openCalls = calls.filter(c => !c.resolution || c.resolution.status === 'OPEN');
  const resolvedCalls = calls.filter(c => c.resolution && ['CORRECT', 'INCORRECT', 'PUSH', 'VOID'].includes(c.resolution.status));
  
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Base Stocks Call Desk</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 1000px; margin: 0 auto; padding: 20px; line-height: 1.6; }
    h1, h2 { color: #1a1a1a; }
    .disclaimer { background: #fff3cd; border: 1px solid #ffc107; padding: 12px; border-radius: 4px; margin-bottom: 20px; }
    .scoreboard { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 30px; }
    .stat { background: #f8f9fa; padding: 16px; border-radius: 8px; text-align: center; }
    .stat-value { font-size: 28px; font-weight: bold; color: #1a1a1a; }
    .stat-label { font-size: 14px; color: #666; }
    .win { color: #157347; } .loss { color: #b02a37; } .push { color: #664d03; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 30px; }
    th, td { padding: 10px; text-align: left; border-bottom: 1px solid #eee; }
    th { background: #f8f9fa; font-weight: 600; }
    .status { padding: 4px 8px; border-radius: 4px; font-size: 12px; font-weight: 600; }
    .status-CORRECT { background: #d1e7dd; color: #157347; }
    .status-INCORRECT { background: #f8d7da; color: #b02a37; }
    .status-PUSH { background: #fff3cd; color: #664d03; }
    .status-OPEN { background: #cff4fc; color: #087990; }
    .status-VOID { background: #e2e3e5; color: #41464b; }
    .example-badge { background: #6c757d; color: white; padding: 2px 6px; border-radius: 3px; font-size: 11px; }
    a { color: #0d6efd; text-decoration: none; }
    a:hover { text-decoration: underline; }
    .nav-link { display: inline-block; margin-right: 16px; margin-bottom: 20px; }
  </style>
</head>
<body>
  <div class="disclaimer"><strong>Research only, not trading advice.</strong> This feed publishes directional calls (UP/DOWN, 24h horizon) for Coinbase tokenized stocks on Base chain, scored against Chainlink NAV feeds. All data is public and verifiable.</div>
  
  <h1>Base Stocks Call Desk</h1>
  
  <div class="nav-link"><a href="methodology.html">Methodology</a></div>
  <div class="nav-link"><a href="stocks/AAPLc.html">AAPLc</a></div>
  <div class="nav-link"><a href="stocks/NVDAc.html">NVDAc</a></div>
  <div class="nav-link"><a href="stocks/METAc.html">METAc</a></div>
  <div class="nav-link"><a href="stocks/GOOGLc.html">GOOGLc</a></div>
  <div class="nav-link"><a href="calls.json">Raw JSON</a></div>
  
  <h2>Scoreboard</h2>
  <div class="scoreboard">
    <div class="stat"><div class="stat-value">${scoreboard.total}</div><div class="stat-label">Total Calls</div></div>
    <div class="stat"><div class="stat-value win">${scoreboard.correct}</div><div class="stat-label">Correct</div></div>
    <div class="stat"><div class="stat-value loss">${scoreboard.incorrect}</div><div class="stat-label">Incorrect</div></div>
    <div class="stat"><div class="stat-value push">${scoreboard.push}</div><div class="stat-label">Push</div></div>
    <div class="stat"><div class="stat-value">${scoreboard.open}</div><div class="stat-label">Open</div></div>
    <div class="stat"><div class="stat-value">${scoreboard.void}</div><div class="stat-label">Void</div></div>
    <div class="stat"><div class="stat-value">${(scoreboard.winRate * 100).toFixed(1)}%</div><div class="stat-label">Win Rate</div></div>
    <div class="stat"><div class="stat-value">${scoreboard.streak.current} (${scoreboard.streak.type})</div><div class="stat-label">Current Streak</div></div>
    <div class="stat"><div class="stat-value">${scoreboard.streak.longest}</div><div class="stat-label">Longest Streak</div></div>
  </div>
  
  <h2>Open Calls</h2>
  ${openCalls.length === 0 ? '<p>No open calls.</p>' : generateCallsTable(openCalls)}
  
  <h2>Resolved Calls</h2>
  ${resolvedCalls.length === 0 ? '<p>No resolved calls.</p>' : generateCallsTable(resolvedCalls)}
  
  <hr>
  <p><small>Built at ${new Date().toISOString()}. Data sources: Coinbase Tokenized Stocks API, Chainlink NAV feeds on Base, DexScreener.</small></p>
</body>
</html>`;
}

function generateStockHtml(ticker: string, calls: CallWithResolution[], scoreboard: ScoreboardStats): string {
  const stockStat = scoreboard.perStock[ticker] || { correct: 0, incorrect: 0, push: 0, total: 0 };
  
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${ticker} - Base Stocks Call Desk</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 900px; margin: 0 auto; padding: 20px; line-height: 1.6; }
    .disclaimer { background: #fff3cd; border: 1px solid #ffc107; padding: 12px; border-radius: 4px; margin-bottom: 20px; }
    .back-link { display: inline-block; margin-bottom: 20px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 10px; text-align: left; border-bottom: 1px solid #eee; }
    th { background: #f8f9fa; }
    .status { padding: 4px 8px; border-radius: 4px; font-size: 12px; font-weight: 600; }
    .status-CORRECT { background: #d1e7dd; color: #157347; }
    .status-INCORRECT { background: #f8d7da; color: #b02a37; }
    .status-PUSH { background: #fff3cd; color: #664d03; }
    .status-OPEN { background: #cff4fc; color: #087990; }
    .status-VOID { background: #e2e3e5; color: #41464b; }
    .example-badge { background: #6c757d; color: white; padding: 2px 6px; border-radius: 3px; font-size: 11px; }
    .evidence { font-size: 13px; color: #666; }
    .reasoning { font-style: italic; color: #444; }
  </style>
</head>
<body>
  <div class="disclaimer"><strong>Research only, not trading advice.</strong> This feed publishes directional calls (UP/DOWN, 24h horizon) for Coinbase tokenized stocks on Base chain, scored against Chainlink NAV feeds.</div>
  
  <a class="back-link" href="../index.html">&larr; Back to Dashboard</a>
  
  <h1>${ticker}</h1>
  
  <div style="margin-bottom: 20px;">
    <strong>Token:</strong> ${VERIFIED_FEEDS[ticker as keyof typeof VERIFIED_FEEDS].tokenAddress}<br>
    <strong>Chainlink Feed:</strong> ${VERIFIED_FEEDS[ticker as keyof typeof VERIFIED_FEEDS].feedAddress}<br>
    <strong>Record:</strong> ${stockStat.correct}W / ${stockStat.incorrect}L / ${stockStat.push}P (${stockStat.total} total)
  </div>
  
  <table>
    <thead>
      <tr><th>ID</th><th>Issued</th><th>Direction</th><th>NAV at Issue</th><th>Confidence</th><th>Status</th><th>Resolution NAV</th><th>Evidence</th></tr>
    </thead>
    <tbody>
      ${calls.map(call => `
        <tr>
          <td>${call.id}${call.isExample ? ' <span class="example-badge">EXAMPLE</span>' : ''}</td>
          <td>${new Date(call.issuedAt).toLocaleString()}</td>
          <td>${call.direction}</td>
          <td>${call.navAtIssue.toFixed(2)}</td>
          <td>${(call.confidence * 100).toFixed(0)}%</td>
          <td><span class="status status-${call.resolution?.status || 'OPEN'}">${call.resolution?.status || 'OPEN'}</span></td>
          <td>${call.resolution?.resolutionNav ? call.resolution.resolutionNav.toFixed(2) : '-'}</td>
          <td class="evidence">
            ${call.resolution?.evidence ? `
              Round: ${call.resolution.evidence.roundId}<br>
              Updated: ${new Date(call.resolution.evidence.updatedAt * 1000).toISOString()}<br>
              <a href="${call.resolution.evidence.basescanUrl}" target="_blank">View on Basescan</a>
            ` : 'No resolution data'}
          </td>
        </tr>
      `).join('')}
    </tbody>
  </table>
  
  <hr>
  <p><small>Built at ${new Date().toISOString()}. Research only, not trading advice.</small></p>
</body>
</html>`;
}

function generateMethodologyHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Methodology - Base Stocks Call Desk</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 900px; margin: 0 auto; padding: 20px; line-height: 1.7; }
    .disclaimer { background: #fff3cd; border: 1px solid #ffc107; padding: 12px; border-radius: 4px; margin-bottom: 20px; }
    .back-link { display: inline-block; margin-bottom: 20px; }
    h1, h2, h3 { color: #1a1a1a; }
    code { background: #f8f9fa; padding: 2px 6px; border-radius: 3px; }
    pre { background: #f8f9fa; padding: 16px; border-radius: 8px; overflow-x: auto; }
    ul { padding-left: 20px; }
    li { margin-bottom: 8px; }
  </style>
</head>
<body>
  <div class="disclaimer"><strong>Research only, not trading advice.</strong> This feed publishes directional calls (UP/DOWN, 24h horizon) for Coinbase tokenized stocks on Base chain, scored against Chainlink NAV feeds.</div>
  
  <a class="back-link" href="index.html">&larr; Back to Dashboard</a>
  
  <h1>Methodology</h1>
  
  <h2>Overview</h2>
  <p>The Call Desk publishes directional price calls for Coinbase tokenized stocks on Base chain (chain ID 8453). Each call predicts whether the Chainlink NAV (Net Asset Value) feed will be higher (UP) or lower (DOWN) after a 24-hour horizon.</p>
  
  <h2>Data Sources</h2>
  <ul>
    <li><strong>Coinbase Tokenized Stocks API:</strong> https://api.coinbase.com/v1/tokenized-stocks - provides token list, metadata, total supply, and NAV feed registry.</li>
    <li><strong>Chainlink NAV Feeds:</strong> V3 Aggregator contracts on Base. Function <code>latestRoundData()</code> returns <code>answer</code> (8 decimals, total-return NAV), <code>updatedAt</code>, <code>roundId</code>. Feeds update 24/5 with 0.5% deviation or 24h heartbeat. NAV holds last value outside market hours.</li>
    <li><strong>DexScreener API:</strong> https://api.dexscreener.com/tokens/v1/base/{address} - provides DEX price, 24h volume, and liquidity for token pairs.</li>
  </ul>
  
  <h2>Verified Tokens and Feeds</h2>
  <p>Only 14 tokens have Chainlink NAV feeds. Four are verified fixtures:</p>
  <ul>
    <li>AAPLc: token 0xb200000000000000000000C2e324d24d7eEcd1fb, feed 0x787f13dEa48Db0897CbCDD985de77809D837F988</li>
    <li>NVDAc: token 0xb20000000000000000000078ee7ce2fE4908108C, feed 0x04689a41629776563E6822F76f2e57D148d28513</li>
    <li>METAc: token 0xb2000000000000000000008bC8786B856E61707C, feed 0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D</li>
    <li>GOOGLc: token 0xb2000000000000000000002D0BA3164cc74f58B7, feed 0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2</li>
  </ul>
  
  <h2>Call Generation</h2>
  <ul>
    <li>One call per stock per day maximum.</li>
    <li>Maximum four calls per day total.</li>
    <li>Each call includes: unique ID, ticker, token address, feed address, direction (UP/DOWN), issuedAt (ISO 8601), NAV at issue, 24h horizon, confidence (0-1), reasoning (1-3 sentences), EIP-191 signature.</li>
    <li>Reasoning references only sourced numbers (NAV, DEX price, volume). Unknown values written as "unknown", never zero or invented.</li>
    <li>If no LLM API key is configured, a clearly labeled stub returns fixture reasoning.</li>
  </ul>
  
  <h2>Resolution Rules</h2>
  <ul>
    <li><strong>Resolution NAV:</strong> First FRESH Chainlink reading at or after <code>issuedAt + 24h</code>.</li>
    <li><strong>FRESH:</strong> <code>updatedAt</code> strictly greater than the reading at issue, and value timestamp within the window.</li>
    <li><strong>Correct:</strong> sign(resolutionNav - navAtIssue) == direction.</li>
    <li><strong>Incorrect:</strong> sign(resolutionNav - navAtIssue) != direction.</li>
    <li><strong>Push:</strong> resolutionNav == navAtIssue (zero change).</li>
    <li><strong>Open:</strong> No fresh NAV yet at <code>issuedAt + 24h</code>. Remains OPEN through <code>issuedAt + 48h</code> grace period.</li>
    <li><strong>Void:</strong> If still no fresh NAV by <code>issuedAt + 72h</code>, call becomes VOID.</li>
    <li>Weekend/holiday gaps: NAV holds last value; staleness matters. Only fresh readings (newer updatedAt) count.</li>
  </ul>
  
  <h2>Signing and Verification</h2>
  <ul>
    <li>EIP-191 personal_sign via viem <code>signMessage</code> / <code>verifyMessage</code>.</li>
    <li>Agent wallet: one generated keypair per project. Private key stored only in .env (never committed).</li>
    <li>Signing is for call attribution only, not for transactions.</li>
  </ul>
  
  <h2>Public Feed</h2>
  <ul>
    <li>Static site generated to <code>public/</code>: <code>index.html</code>, <code>stocks/{ticker}.html</code>, <code>methodology.html</code>, <code>calls.json</code>.</li>
    <li>Scoreboard shows wins/losses/pushes, win rate, per-stock breakdown, streaks.</li>
    <li>Each resolved call includes Basescan link to feed contract read.</li>
    <li>Example calls marked EXAMPLE are clearly labeled and not real.</li>
  </ul>
  
  <hr>
  <p><small>Built at ${new Date().toISOString()}. Research only, not trading advice.</small></p>
</body>
</html>`;
}

function generateCallsTable(calls: CallWithResolution[]): string {
  return `<table>
    <thead>
      <tr><th>ID</th><th>Ticker</th><th>Issued</th><th>Direction</th><th>NAV at Issue</th><th>Confidence</th><th>Status</th><th>Resolution NAV</th></tr>
    </thead>
    <tbody>
      ${calls.map(call => `
        <tr>
          <td>${call.id}${call.isExample ? ' <span class="example-badge">EXAMPLE</span>' : ''}</td>
          <td>${call.ticker}</td>
          <td>${new Date(call.issuedAt).toLocaleString()}</td>
          <td>${call.direction}</td>
          <td>${call.navAtIssue.toFixed(2)}</td>
          <td>${(call.confidence * 100).toFixed(0)}%</td>
          <td><span class="status status-${call.resolution?.status || 'OPEN'}">${call.resolution?.status || 'OPEN'}</span></td>
          <td>${call.resolution?.resolutionNav ? call.resolution.resolutionNav.toFixed(2) : '-'}</td>
        </tr>
      `).join('')}
    </tbody>
  </table>`;
}

await buildFeed();
