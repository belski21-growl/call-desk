import { Call } from './schema.js';

export interface DailyLimitsResult {
  allowedTickers: string[];
  skippedTickers: string[];
  skippedReason: Record<string, string>;
}

export function filterCallsByDailyLimits(
  existingCalls: Call[],
  candidateTickers: string[],
  issuedAt: Date = new Date()
): DailyLimitsResult {
  const issueDate = issuedAt.toISOString().slice(0, 10);
  
  const callsToday = existingCalls.filter(call => {
    const callDate = new Date(call.issuedAt).toISOString().slice(0, 10);
    return callDate === issueDate;
  });
  
  const tickersToday = new Set(callsToday.map(c => c.ticker));
  const countToday = callsToday.length;
  
  const allowedTickers: string[] = [];
  const skippedTickers: string[] = [];
  const skippedReason: Record<string, string> = {};
  
  for (const ticker of candidateTickers) {
    if (tickersToday.has(ticker)) {
      skippedTickers.push(ticker);
      skippedReason[ticker] = `Already has a call today (${issueDate})`;
    } else if (countToday + allowedTickers.length >= 4) {
      skippedTickers.push(ticker);
      skippedReason[ticker] = `Daily limit of 4 calls reached (${countToday} existing + ${allowedTickers.length} new)`;
    } else {
      allowedTickers.push(ticker);
    }
  }
  
  return { allowedTickers, skippedTickers, skippedReason };
}
