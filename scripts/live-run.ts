import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { Signer } from '../src/calls/signer.js';
import { generateDailyCalls } from '../src/calls/generator.js';
import { validateCall } from '../src/calls/schema.js';
import { filterCallsByDailyLimits } from '../src/calls/daily-limits.js';
import { Call } from '../src/calls/schema.js';

const __dirname = join(fileURLToPath(import.meta.url), '..');
const PROJECT_ROOT = join(__dirname, '..');
const DATA_DIR = join(PROJECT_ROOT, 'data');
const CALLS_PATH = join(DATA_DIR, 'calls.json');

export const EXPECTED_AGENT_ADDRESS = '0xcFB641da79441A44462cf5E0139c48285483AB24';

// Does the reasoning quote the live NAV? The LLM usually quotes the exact
// value from the prompt (full precision, e.g. 134.07948788), sometimes
// rounded to 2 decimals (134.08). Accept any decimal in the reasoning
// within 0.005 of the NAV: the max error of rounding to 2 decimals.
// A DEX price is normally further away, so it cannot pass as the NAV.
export function reasoningContainsNav(reasoning: string, navAtIssue: number): boolean {
  const numbers = reasoning.match(/\d+\.\d+/g) || [];
  return numbers.some((n) => Math.abs(parseFloat(n) - navAtIssue) < 0.005);
}

const AGENT_ADDRESS = EXPECTED_AGENT_ADDRESS;

function loadCalls(): Call[] {
  if (!existsSync(CALLS_PATH)) return [];
  try {
    const data = readFileSync(CALLS_PATH, 'utf-8');
    return JSON.parse(data) as Call[];
  } catch {
    return [];
  }
}

function saveCalls(calls: Call[]): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(CALLS_PATH, JSON.stringify(calls, null, 2));
}

async function main() {
  // (a) Require LLM_API_KEY and AGENT_PRIVATE_KEY
  const llmApiKey = process.env.LLM_API_KEY;
  const agentPrivateKey = process.env.AGENT_PRIVATE_KEY;
  
  if (!llmApiKey) {
    console.error('ERROR: LLM_API_KEY not set in environment');
    process.exit(1);
  }
  if (!agentPrivateKey) {
    console.error('ERROR: AGENT_PRIVATE_KEY not set in environment');
    process.exit(1);
  }
  
  // (b) Assert signer address matches expected
  const signer = Signer.fromPrivateKey(agentPrivateKey as `0x${string}`);
  if (signer.address.toLowerCase() !== AGENT_ADDRESS.toLowerCase()) {
    console.error(`ERROR: Signer address ${signer.address} does not match expected ${AGENT_ADDRESS}`);
    process.exit(1);
  }
  
  // (c) Read existing calls, enforce daily limits
  const existingCalls = loadCalls();
  const issuedAt = new Date();
  const universe: ('AAPLc' | 'NVDAc' | 'METAc' | 'GOOGLc')[] = ['AAPLc', 'NVDAc', 'METAc', 'GOOGLc'];
  
  const { allowedTickers, skippedTickers, skippedReason } = filterCallsByDailyLimits(
    existingCalls,
    universe,
    issuedAt
  );
  
  for (const ticker of skippedTickers) {
    console.log(`SKIP ${ticker}: ${skippedReason[ticker]}`);
  }
  
  if (allowedTickers.length === 0) {
    console.log('No tickers allowed today (daily limits reached).');
    console.log(JSON.stringify({ newCalls: [] }, null, 2));
    process.exit(0);
  }
  
  // (d) Generate calls with strict=true, only for the remaining tickers
  let newCalls: Call[];
  try {
    newCalls = await generateDailyCalls(signer, issuedAt, true, allowedTickers as ('AAPLc' | 'NVDAc' | 'METAc' | 'GOOGLc')[]);
  } catch (error) {
    console.error('ERROR: All remaining tickers failed in strict mode:', error);
    process.exit(1);
  }
  
  // (e) Validate each new call
  const validCalls: Call[] = [];
  const summary: Array<{
    ticker: string;
    direction: 'UP' | 'DOWN';
    navAtIssue: number;
    issuedAt: string;
    confidence: number;
    signatureVerified: boolean;
  }> = [];
  
  for (const call of newCalls) {
    let signatureVerified = false;
    let validationError: string | null = null;
    
    try {
      if (!validateCall(call)) {
        validationError = 'validateCall returned false';
      } else {
        // Check reasoning quotes the live NAV value (exact or rounded)
        if (!reasoningContainsNav(call.reasoning, call.navAtIssue)) {
          validationError = `Reasoning does not contain live NAV value ${call.navAtIssue}`;
          console.error(`Reasoning was: ${call.reasoning}`);
        } else {
          // Verify signature
          const message = JSON.stringify({
            id: call.id,
            ticker: call.ticker,
            direction: call.direction,
            issuedAt: call.issuedAt,
            navAtIssue: call.navAtIssue
          });
          signatureVerified = await Signer.verify(message, call.signature, signer.address);
          if (!signatureVerified) {
            validationError = 'EIP-191 signature verification failed';
          }
        }
      }
    } catch (error) {
      validationError = `Validation error: ${error instanceof Error ? error.message : String(error)}`;
    }
    
    if (validationError) {
      console.error(`VALIDATION FAILED for ${call.ticker}: ${validationError}`);
    } else {
      validCalls.push(call);
      summary.push({
        ticker: call.ticker,
        direction: call.direction,
        navAtIssue: call.navAtIssue,
        issuedAt: call.issuedAt,
        confidence: call.confidence,
        signatureVerified
      });
    }
  }
  
  // (f) Append valid calls to data/calls.json
  if (validCalls.length > 0) {
    const allCalls = [...existingCalls, ...validCalls];
    // Dedupe by call id (keep first occurrence)
    const seen = new Set<string>();
    const deduped = allCalls.filter(call => {
      if (seen.has(call.id)) return false;
      seen.add(call.id);
      return true;
    });
    saveCalls(deduped);
  }
  
  // (g) Print JSON summary
  console.log(JSON.stringify({ newCalls: summary }, null, 2));
  
  // Exit non-zero if any LLM/NAV failure (i.e., not all allowed tickers produced valid calls)
  if (validCalls.length < allowedTickers.length) {
    process.exit(1);
  }
}

const isMainModule = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  main().catch(error => {
    console.error('UNEXPECTED ERROR:', error);
    process.exit(1);
  });
}
