import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { Call, generateCallId } from '../calls/schema.js';
import { navDataToReading } from '../calls/resolution.js';
import { VERIFIED_FEEDS, VerifiedTicker, fetchAllVerifiedNavs, fetchRoundHistory } from '../clients/chainlink.js';
import { calculateScoreboard, ScoreboardStats, CallWithResolution } from './scoreboard.js';
import { Signer } from '../calls/signer.js';
import {
  StoredCall,
  isTerminalResolution,
  resolveWithFreeze,
  saveStoredCalls
} from './freeze.js';

const __dirname = join(fileURLToPath(import.meta.url), '..');
const PROJECT_ROOT = join(__dirname, '..', '..');
const PUBLIC_DIR = join(PROJECT_ROOT, 'public');
const STOCKS_DIR = join(PUBLIC_DIR, 'stocks');
const CALLS_PATH = join(PROJECT_ROOT, 'data', 'calls.json');

function loadStoredCalls(): StoredCall[] {
  if (!existsSync(CALLS_PATH)) return [];
  try {
    return JSON.parse(readFileSync(CALLS_PATH, 'utf-8'));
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

  // First resolution must use the FIRST fresh reading at/after the horizon,
  // which only the full round history can tell. Fetch history per ticker
  // that still has an unresolved real call, walking back to its earliest
  // issue time. Frozen (terminal) calls need no readings at all.
  // If history fetch fails for a ticker, fall back to latest-only (the old
  // behaviour) and warn loudly: that build's first-resolutions are NOT
  // trustworthy and must not be treated as canonical.
  const unresolvedTickers = new Set<string>();
  for (const call of storedCalls) {
    if (!call.isExample && !isTerminalResolution(call.resolution)) {
      unresolvedTickers.add(call.ticker);
    }
  }

  for (const ticker of unresolvedTickers) {
    const feedAddress = VERIFIED_FEEDS[ticker as VerifiedTicker].feedAddress;
    const earliestIssue = Math.min(
      ...storedCalls
        .filter(c => c.ticker === ticker && !c.isExample && !isTerminalResolution(c.resolution))
        .map(c => new Date(c.issuedAt).getTime())
    );
    try {
      const history = await fetchRoundHistory(feedAddress, earliestIssue, 100);
      navReadingsMap.set(
        ticker,
        history.map(r => ({
          nav: r.answer,
          updatedAt: r.updatedAt,
          roundId: r.roundId,
          feedAddress
        }))
      );
      const oldest = history[0];
      console.log(`Round history for ${ticker}: ${history.length} rounds back to ${oldest ? new Date(oldest.updatedAt * 1000).toISOString() : 'n/a'}`);
    } catch (error) {
      console.warn(`WARNING: round-history fetch failed for ${ticker}, falling back to latest-only readings (first-resolutions from this build are NOT canonical):`, error);
    }
  }

  // Latest-only fallback for tickers whose history fetch failed (or that
  // have no history yet): one reading per feed, as before.
  const needLatest = [...unresolvedTickers].filter(t => !navReadingsMap.has(t));
  if (needLatest.length > 0) {
    try {
      const currentNavs = await fetchAllVerifiedNavs();
      for (const ticker of needLatest) {
        const navData = currentNavs[ticker as VerifiedTicker];
        if (!navData) continue;
        const reading = navDataToReading(navData);
        if (!navReadingsMap.has(ticker)) navReadingsMap.set(ticker, []);
        navReadingsMap.get(ticker)!.push(reading);
      }
    } catch (error) {
      console.warn('Could not fetch live NAV data for resolution:', error);
    }
  }

  let newlyResolvedCount = 0;
  for (const call of allCalls) {
    if (call.isExample) {
      call.resolution = { status: 'OPEN' };
      continue;
    }
    const readings = navReadingsMap.get(call.ticker) || [];
    const { resolution, newlyTerminal } = resolveWithFreeze(call, readings);
    call.resolution = resolution;
    if (newlyTerminal) newlyResolvedCount++;
  }

  // Freeze: persist every newly-terminal resolution to data/calls.json so
  // the next build reuses it verbatim instead of recomputing.
  if (newlyResolvedCount > 0) {
    saveStoredCalls(storedCalls, CALLS_PATH);
    console.log(`Froze ${newlyResolvedCount} newly-resolved call(s) into data/calls.json`);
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

const SHARED_CSS = `/* Call Desk design tokens (design-dna Phase 3, from user description:
   dark trading-desk, not plain white):
   desk bg #0E141B | panel #161E27 | table head #1C2632 | hairline #26313E |
   ink #E8EEF4 | muted #93A1B0 | accent Base blue #2E7CF6 (links #6EA8FE) |
   bull #34D399 | bear #F87171 | push #FBBF24 | open #38BDF8 | void #A8B6C6 |
   Type: system sans for headings/body, system mono for tickers/NAV/IDs/
   addresses/stat numbers (tabular-nums). One shared sheet for all 3 pages. */
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; max-width: 1024px; margin: 0 auto; padding: 28px 20px 48px; line-height: 1.6; color: #E8EEF4; background-color: #0E141B; background-image: radial-gradient(900px 320px at 50% -80px, rgba(46,124,246,.20), rgba(46,124,246,0) 70%), linear-gradient(rgba(147,161,176,.05) 1px, transparent 1px), linear-gradient(90deg, rgba(147,161,176,.05) 1px, transparent 1px); background-size: auto, 100% 28px, 28px 100%; }
    h1 { font-size: 30px; line-height: 1.15; letter-spacing: -0.02em; font-weight: 800; margin: 0 0 6px; }
    h2 { font-size: 17px; font-weight: 700; letter-spacing: -0.01em; margin: 36px 0 14px; padding-left: 12px; border-left: 3px solid #2E7CF6; }
    .subtitle { color: #93A1B0; margin: 0 0 24px; max-width: 68ch; }
    .disclaimer { background: rgba(232,161,60,.10); border: 1px solid rgba(232,161,60,.45); color: #F3D9A4; padding: 12px 16px; border-radius: 6px; margin-bottom: 24px; font-size: 14px; }
    .disclaimer strong { color: #FBD38D; }
    .scoreboard { display: grid; grid-template-columns: repeat(5, 1fr); gap: 1px; margin-bottom: 28px; background: #26313E; border: 1px solid #26313E; border-radius: 8px; overflow: hidden; }
    .stat { background: #161E27; padding: 16px 14px; text-align: left; }
    .stat-value { font-family: ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, "Liberation Mono", monospace; font-size: 26px; font-weight: 700; color: #E8EEF4; line-height: 1.2; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .stat-streak { font-size: 20px; }
    .stat-label { font-size: 12px; color: #93A1B0; margin-top: 4px; letter-spacing: .04em; }
    .win { color: #34D399; } .loss { color: #F87171; } .push { color: #FBBF24; } .open { color: #38BDF8; } .void { color: #A8B6C6; }
    .table-wrap { overflow-x: auto; margin-bottom: 28px; border: 1px solid #26313E; border-radius: 8px; background: #161E27; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    th, td { padding: 11px 12px; text-align: left; border-bottom: 1px solid #26313E; vertical-align: top; font-variant-numeric: tabular-nums; }
    th { background: #1C2632; font-weight: 600; color: #C7D2DE; white-space: nowrap; font-size: 12px; letter-spacing: .03em; }
    tbody tr:last-child td { border-bottom: none; }
    tbody tr:hover td { background: rgba(46,124,246,.06); }
    td:first-child { font-family: ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, "Liberation Mono", monospace; font-size: 13px; }
    .dir-up { color: #34D399; font-weight: 700; font-family: ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, "Liberation Mono", monospace; }
    .dir-down { color: #F87171; font-weight: 700; font-family: ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, "Liberation Mono", monospace; }
    .status { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; white-space: nowrap; border: 1px solid transparent; }
    .status-CORRECT { background: rgba(52,211,153,.12); color: #34D399; border-color: rgba(52,211,153,.40); }
    .status-INCORRECT { background: rgba(248,113,113,.12); color: #F87171; border-color: rgba(248,113,113,.40); }
    .status-PUSH { background: rgba(251,191,36,.12); color: #FBBF24; border-color: rgba(251,191,36,.40); }
    .status-OPEN { background: rgba(56,189,248,.12); color: #38BDF8; border-color: rgba(56,189,248,.40); }
    .status-VOID { background: rgba(148,163,184,.14); color: #A8B6C6; border-color: rgba(148,163,184,.40); }
    .example-badge { background: #26313E; color: #CBD5E1; border: 1px solid #3A4A5C; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700; letter-spacing: .04em; margin-left: 6px; vertical-align: middle; }
    a { color: #6EA8FE; text-decoration: none; }
    a:hover { color: #9CC2FF; text-decoration: underline; }
    a:focus-visible { outline: 2px solid #2E7CF6; outline-offset: 2px; }
    .nav-links { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 28px; padding: 14px 0; border-top: 1px solid #26313E; border-bottom: 1px solid #26313E; }
    .nav-link { font-family: ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, "Liberation Mono", monospace; font-size: 13px; font-weight: 600; padding: 6px 12px; border: 1px solid #26313E; border-radius: 6px; background: #161E27; color: #C7D2DE; }
    .nav-link:hover { border-color: #2E7CF6; color: #E8EEF4; text-decoration: none; }
    .back-link { display: inline-block; margin-bottom: 24px; font-size: 14px; }
    .section-divider { margin: 32px 0; border-top: 1px solid #26313E; }
    .empty-state { color: #93A1B0; font-style: italic; padding: 16px 0; }
    .confidence-bar { display: inline-block; width: 80px; height: 6px; background: #26313E; border-radius: 3px; overflow: hidden; vertical-align: middle; margin-left: 8px; }
    .confidence-fill { height: 100%; background: #2E7CF6; }
    .meta { background: #161E27; border: 1px solid #26313E; border-radius: 8px; padding: 16px; margin-bottom: 24px; font-size: 14px; }
    .meta-row { display: flex; gap: 24px; flex-wrap: wrap; }
    .meta-item { flex: 1; min-width: 200px; }
    .meta-label { font-weight: 600; color: #C7D2DE; margin-bottom: 4px; }
    .meta-value { font-family: ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, "Liberation Mono", monospace; font-size: 13px; color: #A8B6C6; word-break: break-all; }
    .record { font-size: 14px; color: #93A1B0; margin-top: 8px; }
    .evidence { font-size: 13px; color: #93A1B0; line-height: 1.5; }
    .evidence a { font-weight: 500; }
    .reasoning { color: #D5DEE8; background: #101820; border-left: 3px solid #2E7CF6; padding: 10px 14px; margin: 8px 0; border-radius: 0 6px 6px 0; font-size: 14px; line-height: 1.5; }
    .reasoning-label { font-weight: 600; color: #C7D2DE; margin-bottom: 6px; display: block; font-size: 13px; }
    ul { padding-left: 20px; }
    li { margin-bottom: 8px; }
    code { background: #0B1118; border: 1px solid #26313E; color: #93C5FD; padding: 2px 6px; border-radius: 4px; font-size: 13px; font-family: ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, "Liberation Mono", monospace; }
    .card { background: #161E27; border: 1px solid #26313E; border-radius: 8px; padding: 20px; margin-bottom: 20px; }
    .card h3 { margin-top: 0; margin-bottom: 12px; font-size: 16px; }
    .feed-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 8px; font-size: 14px; }
    .feed-label { font-weight: 600; color: #C7D2DE; }
    .feed-value { font-family: ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, "Liberation Mono", monospace; font-size: 13px; color: #A8B6C6; word-break: break-all; }
    .footer-rule { border: none; border-top: 1px solid #26313E; margin-top: 40px; }
    .footer { font-size: 13px; color: #7C8B9A; }
    @media (max-width: 640px) { body { padding: 20px 14px 40px; } h1 { font-size: 24px; } .scoreboard { grid-template-columns: repeat(3, 1fr); } .stat { padding: 12px 10px; } .stat-value { font-size: 22px; } .stat-streak { font-size: 15px; } th, td { padding: 9px 10px; } .feed-row { grid-template-columns: 1fr; } }
    @media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition: none !important; } }
`;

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
${SHARED_CSS}
  </style>
</head>
<body>
  <div class="disclaimer"><strong>Research only, not trading advice.</strong> This feed publishes directional calls (UP/DOWN, 24h horizon) for Coinbase tokenized stocks on Base chain, scored against Chainlink NAV feeds. All data is public and verifiable.</div>
  
  <h1>Base Stocks Call Desk</h1>
  <p class="subtitle">Daily directional price calls for Coinbase tokenized stocks on Base (chain 8453), resolved against Chainlink NAV feeds.</p>
  
  <div class="nav-links">
    <a class="nav-link" href="methodology.html">Methodology</a>
    <a class="nav-link" href="stocks/AAPLc.html">AAPLc</a>
    <a class="nav-link" href="stocks/NVDAc.html">NVDAc</a>
    <a class="nav-link" href="stocks/METAc.html">METAc</a>
    <a class="nav-link" href="stocks/GOOGLc.html">GOOGLc</a>
    <a class="nav-link" href="calls.json">Raw JSON</a>
  </div>
  
  <h2>Scoreboard</h2>
  <div class="scoreboard">
    <div class="stat"><div class="stat-value">${scoreboard.total}</div><div class="stat-label">Total Calls</div></div>
    <div class="stat"><div class="stat-value win">${scoreboard.correct}</div><div class="stat-label">Correct</div></div>
    <div class="stat"><div class="stat-value loss">${scoreboard.incorrect}</div><div class="stat-label">Incorrect</div></div>
    <div class="stat"><div class="stat-value push">${scoreboard.push}</div><div class="stat-label">Push</div></div>
    <div class="stat"><div class="stat-value open">${scoreboard.open}</div><div class="stat-label">Open</div></div>
    <div class="stat"><div class="stat-value void">${scoreboard.void}</div><div class="stat-label">Void</div></div>
    <div class="stat"><div class="stat-value">${(scoreboard.winRate * 100).toFixed(1)}%</div><div class="stat-label">Win Rate</div></div>
    <div class="stat"><div class="stat-value stat-streak">${scoreboard.streak.current} (${scoreboard.streak.type})</div><div class="stat-label">Current Streak</div></div>
    <div class="stat"><div class="stat-value">${scoreboard.streak.longest}</div><div class="stat-label">Longest Streak</div></div>
  </div>
  
  <h2>Open Calls</h2>
  ${openCalls.length === 0 ? '<p class="empty-state">No open calls.</p>' : '<div class="table-wrap">' + generateCallsTable(openCalls) + '</div>'}
  
  <div class="section-divider"></div>
  
  <h2>Resolved Calls</h2>
  ${resolvedCalls.length === 0 ? '<p class="empty-state">No resolved calls.</p>' : '<div class="table-wrap">' + generateCallsTable(resolvedCalls) + '</div>'}
  
  <hr class="footer-rule">
  <p class="footer">Built at ${new Date().toISOString()}. Data sources: Coinbase Tokenized Stocks API, Chainlink NAV feeds on Base, DexScreener.</p>
</body>
</html>`;
}

function generateStockHtml(ticker: string, calls: CallWithResolution[], scoreboard: ScoreboardStats): string {
  const stockStat = scoreboard.perStock[ticker] || { correct: 0, incorrect: 0, push: 0, total: 0 };
  const feedInfo = VERIFIED_FEEDS[ticker as keyof typeof VERIFIED_FEEDS];
  
  // Separate open and resolved calls for this stock
  const openCalls = calls.filter(c => !c.resolution || c.resolution.status === 'OPEN');
  const resolvedCalls = calls.filter(c => c.resolution && ['CORRECT', 'INCORRECT', 'PUSH', 'VOID'].includes(c.resolution.status));
  
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${ticker} - Base Stocks Call Desk</title>
  <style>
${SHARED_CSS}
  </style>
</head>
<body>
  <div class="disclaimer"><strong>Research only, not trading advice.</strong> This feed publishes directional calls (UP/DOWN, 24h horizon) for Coinbase tokenized stocks on Base chain, scored against Chainlink NAV feeds.</div>
  
  <a class="back-link" href="../index.html">Back to Dashboard</a>
  
  <h1>${ticker}</h1>
  
  <div class="meta">
    <div class="meta-row">
      <div class="meta-item">
        <div class="meta-label">Token Address</div>
        <div class="meta-value">${feedInfo.tokenAddress}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Chainlink Feed</div>
        <div class="meta-value">${feedInfo.feedAddress}</div>
      </div>
    </div>
    <div class="record">Record: ${stockStat.correct}W / ${stockStat.incorrect}L / ${stockStat.push}P (${stockStat.total} total)</div>
  </div>
  
  <h2>Open Calls</h2>
  ${openCalls.length === 0 ? '<p class="empty-state">No open calls for this stock.</p>' : '<div class="table-wrap">' + generateStockCallsTable(openCalls) + '</div>'}
  
  <div class="section-divider"></div>
  
  <h2>Resolved Calls</h2>
  ${resolvedCalls.length === 0 ? '<p class="empty-state">No resolved calls for this stock.</p>' : '<div class="table-wrap">' + generateStockCallsTable(resolvedCalls) + '</div>'}
  
  <hr class="footer-rule">
  <p class="footer">Built at ${new Date().toISOString()}. Research only, not trading advice.</p>
</body>
</html>`;
}

function generateStockCallsTable(calls: CallWithResolution[]): string {
  return `<table>
    <thead>
      <tr><th>ID</th><th>Issued</th><th>Direction</th><th>NAV at Issue</th><th>Confidence</th><th>Status</th><th>Resolution NAV</th><th>Evidence / Reasoning</th></tr>
    </thead>
    <tbody>
      ${calls.map(call => `
        <tr>
          <td>${call.id}${call.isExample ? ' <span class="example-badge">EXAMPLE</span>' : ''}</td>
          <td>${new Date(call.issuedAt).toLocaleString()}</td>
          <td><span class="${call.direction === 'UP' ? 'dir-up' : 'dir-down'}">${call.direction}</span></td>
          <td>${call.navAtIssue.toFixed(2)}</td>
          <td>${(call.confidence * 100).toFixed(0)}%<span class="confidence-bar"><span class="confidence-fill" style="width: ${Math.round(call.confidence * 100)}%"></span></span></td>
          <td><span class="status status-${call.resolution?.status || 'OPEN'}">${call.resolution?.status || 'OPEN'}</span></td>
          <td>${call.resolution?.resolutionNav ? call.resolution.resolutionNav.toFixed(2) : '-'}</td>
          <td>
            ${call.reasoning ? `<div class="reasoning"><span class="reasoning-label">Reasoning:</span> ${call.reasoning}</div>` : ''}
            ${call.resolution?.evidence ? `
              <div class="evidence">
                Round: ${call.resolution.evidence.roundId}<br>
                Updated: ${new Date(call.resolution.evidence.updatedAt * 1000).toISOString()}<br>
                <a href="${call.resolution.evidence.basescanUrl}" target="_blank">View on Basescan</a>
              </div>
            ` : 'No resolution data'}
          </td>
        </tr>
      `).join('')}
    </tbody>
  </table>`;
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
          <td><span class="${call.direction === 'UP' ? 'dir-up' : 'dir-down'}">${call.direction}</span></td>
          <td>${call.navAtIssue.toFixed(2)}</td>
          <td>${(call.confidence * 100).toFixed(0)}%<span class="confidence-bar"><span class="confidence-fill" style="width: ${Math.round(call.confidence * 100)}%"></span></span></td>
          <td><span class="status status-${call.resolution?.status || 'OPEN'}">${call.resolution?.status || 'OPEN'}</span></td>
          <td>${call.resolution?.resolutionNav ? call.resolution.resolutionNav.toFixed(2) : '-'}</td>
        </tr>
      `).join('')}
    </tbody>
  </table>`;
}

function generateMethodologyHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Methodology - Base Stocks Call Desk</title>
  <style>
${SHARED_CSS}
  </style>
</head>
<body>
  <div class="disclaimer"><strong>Research only, not trading advice.</strong> This feed publishes directional calls (UP/DOWN, 24h horizon) for Coinbase tokenized stocks on Base chain, scored against Chainlink NAV feeds.</div>
  
  <a class="back-link" href="index.html">Back to Dashboard</a>
  
  <h1>Methodology</h1>
  <p class="subtitle">How calls are generated, resolved, and scored.</p>
  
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
  <div class="card">
    <div class="feed-row"><span class="feed-label">AAPLc</span><span class="feed-value">token 0xb200000000000000000000C2e324d24d7eEcd1fb, feed 0x787f13dEa48Db0897CbCDD985de77809D837F988</span></div>
    <div class="feed-row"><span class="feed-label">NVDAc</span><span class="feed-value">token 0xb20000000000000000000078ee7ce2fE4908108C, feed 0x04689a41629776563E6822F76f2e57D148d28513</span></div>
    <div class="feed-row"><span class="feed-label">METAc</span><span class="feed-value">token 0xb2000000000000000000008bC8786B856E61707C, feed 0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D</span></div>
    <div class="feed-row"><span class="feed-label">GOOGLc</span><span class="feed-value">token 0xb2000000000000000000002D0BA3164cc74f58B7, feed 0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2</span></div>
  </div>
  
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
  
  <hr class="footer-rule">
  <p class="footer">Built at ${new Date().toISOString()}. Research only, not trading advice.</p>
</body>
</html>`;
}

await buildFeed();
