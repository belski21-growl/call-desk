export type Direction = 'UP' | 'DOWN';

export interface Call {
  id: string;
  ticker: string;
  tokenAddress: `0x${string}`;
  feedAddress: `0x${string}`;
  direction: Direction;
  issuedAt: string;
  navAtIssue: number;
  horizonHours: 24;
  confidence: number;
  reasoning: string;
  signature: string;
  isExample?: boolean;
}

export function validateCall(call: unknown): call is Call {
  if (!call || typeof call !== 'object') return false;
  
  const c = call as Record<string, unknown>;
  
  if (typeof c.id !== 'string' || c.id.length === 0) return false;
  if (typeof c.ticker !== 'string' || c.ticker.length === 0) return false;
  if (typeof c.tokenAddress !== 'string' || !/^0x[a-fA-F0-9]{40}$/.test(c.tokenAddress)) return false;
  if (typeof c.feedAddress !== 'string' || !/^0x[a-fA-F0-9]{40}$/.test(c.feedAddress)) return false;
  if (c.direction !== 'UP' && c.direction !== 'DOWN') return false;
  if (typeof c.issuedAt !== 'string' || isNaN(Date.parse(c.issuedAt))) return false;
  if (typeof c.navAtIssue !== 'number' || c.navAtIssue <= 0 || !isFinite(c.navAtIssue)) return false;
  if (c.horizonHours !== 24) return false;
  if (typeof c.confidence !== 'number' || c.confidence < 0 || c.confidence > 1 || !isFinite(c.confidence)) return false;
  if (typeof c.reasoning !== 'string' || c.reasoning.length === 0) return false;
  if (typeof c.signature !== 'string' || c.signature.length === 0) return false;
  if (c.isExample !== undefined && typeof c.isExample !== 'boolean') return false;
  
  return true;
}

export function validateCallList(calls: Call[]): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const seenPerDay = new Map<string, Set<string>>();
  const dailyCount = new Map<string, number>();
  
  for (const raw of calls) {
    const call: unknown = raw;
    if (!validateCall(call)) {
      errors.push(`Invalid call structure for ${(raw as Call).id}`);
      continue;
    }

    const issueDate = new Date(call.issuedAt).toISOString().slice(0, 10);
    
    if (!seenPerDay.has(issueDate)) {
      seenPerDay.set(issueDate, new Set());
      dailyCount.set(issueDate, 0);
    }
    
    const dayCalls = seenPerDay.get(issueDate)!;
    if (dayCalls.has(call.ticker)) {
      errors.push(`Duplicate call for ${call.ticker} on ${issueDate}`);
    } else {
      dayCalls.add(call.ticker);
    }
    
    const count = dailyCount.get(issueDate)! + 1;
    dailyCount.set(issueDate, count);
    if (count > 4) {
      errors.push(`More than 4 calls on ${issueDate}`);
    }
  }
  
  return { valid: errors.length === 0, errors };
}

export function generateCallId(ticker: string, issuedAt: string): string {
  const date = new Date(issuedAt).toISOString().slice(0, 10).replace(/-/g, '');
  return `${ticker}-${date}`;
}
