import { describe, it, expect } from 'vitest';
import { filterCallsByDailyLimits } from '../daily-limits.js';
import { Call } from '../schema.js';

function makeCall(overrides: Partial<Call> = {}): Call {
  return {
    id: 'AAPLc-20261206',
    ticker: 'AAPLc',
    tokenAddress: '0x123',
    feedAddress: '0x456',
    direction: 'UP',
    issuedAt: '2026-12-06T12:00:00.000Z',
    navAtIssue: 346.13,
    horizonHours: 24,
    confidence: 0.6,
    reasoning: 'Test reasoning',
    signature: '0xsig',
    ...overrides
  };
}

describe('daily limits', () => {
  it('allows all tickers when no existing calls today', () => {
    const existing: Call[] = [];
    const candidates = ['AAPLc', 'NVDAc', 'METAc', 'GOOGLc'];
    
    const result = filterCallsByDailyLimits(existing, candidates, new Date('2026-12-06T12:00:00.000Z'));
    
    expect(result.allowedTickers).toEqual(['AAPLc', 'NVDAc', 'METAc', 'GOOGLc']);
    expect(result.skippedTickers).toEqual([]);
  });
  
  it('skips ticker that already has a call today', () => {
    const existing = [makeCall({ ticker: 'AAPLc', id: 'AAPLc-20261206', issuedAt: '2026-12-06T10:00:00.000Z' })];
    const candidates = ['AAPLc', 'NVDAc', 'METAc', 'GOOGLc'];
    
    const result = filterCallsByDailyLimits(existing, candidates, new Date('2026-12-06T12:00:00.000Z'));
    
    expect(result.allowedTickers).toEqual(['NVDAc', 'METAc', 'GOOGLc']);
    expect(result.skippedTickers).toEqual(['AAPLc']);
    expect(result.skippedReason['AAPLc']).toContain('Already has a call today');
  });
  
  it('allows ticker that had a call yesterday', () => {
    const existing = [makeCall({ ticker: 'AAPLc', id: 'AAPLc-20261205', issuedAt: '2026-12-05T10:00:00.000Z' })];
    const candidates = ['AAPLc', 'NVDAc', 'METAc', 'GOOGLc'];
    
    const result = filterCallsByDailyLimits(existing, candidates, new Date('2026-12-06T12:00:00.000Z'));
    
    expect(result.allowedTickers).toEqual(['AAPLc', 'NVDAc', 'METAc', 'GOOGLc']);
    expect(result.skippedTickers).toEqual([]);
  });
  
  it('enforces max 4 calls per day (existing 3 + 1 new = 4, next is blocked)', () => {
    const existing = [
      makeCall({ ticker: 'AAPLc', id: 'AAPLc-20261206', issuedAt: '2026-12-06T08:00:00.000Z' }),
      makeCall({ ticker: 'NVDAc', id: 'NVDAc-20261206', issuedAt: '2026-12-06T09:00:00.000Z' }),
      makeCall({ ticker: 'METAc', id: 'METAc-20261206', issuedAt: '2026-12-06T10:00:00.000Z' }),
    ];
    const candidates = ['AAPLc', 'NVDAc', 'METAc', 'GOOGLc', 'TSLAc'];
    
    const result = filterCallsByDailyLimits(existing, candidates, new Date('2026-12-06T12:00:00.000Z'));
    
    // AAPLc, NVDAc, METAc already have calls today -> skipped with "Already has a call today"
    // GOOGLc is allowed (4th call)
    // TSLAc is blocked because 3 existing + 1 new = 4 (at limit)
    expect(result.allowedTickers).toEqual(['GOOGLc']);
    expect(result.skippedTickers).toContain('TSLAc');
    expect(result.skippedReason['TSLAc']).toContain('Daily limit of 4 calls reached');
  });
  
  it('allows up to 4 calls total including existing', () => {
    const existing = [
      makeCall({ ticker: 'AAPLc', id: 'AAPLc-20261206', issuedAt: '2026-12-06T08:00:00.000Z' }),
      makeCall({ ticker: 'NVDAc', id: 'NVDAc-20261206', issuedAt: '2026-12-06T09:00:00.000Z' }),
    ];
    const candidates = ['AAPLc', 'NVDAc', 'METAc', 'GOOGLc'];
    
    const result = filterCallsByDailyLimits(existing, candidates, new Date('2026-12-06T12:00:00.000Z'));
    
    expect(result.allowedTickers).toEqual(['METAc', 'GOOGLc']);
    expect(result.skippedTickers).toEqual(['AAPLc', 'NVDAc']);
  });
  
  it('uses UTC date for daily boundary', () => {
    // Call issued at 23:00 UTC on Dec 5
    const existing = [makeCall({ ticker: 'AAPLc', id: 'AAPLc-20261205', issuedAt: '2026-12-05T23:00:00.000Z' })];
    // New call at 01:00 UTC on Dec 6 (same day in UTC)
    const candidates = ['AAPLc'];
    
    const result = filterCallsByDailyLimits(existing, candidates, new Date('2026-12-06T01:00:00.000Z'));
    
    expect(result.allowedTickers).toEqual(['AAPLc']);
    expect(result.skippedTickers).toEqual([]);
  });
  
  it('skips correctly when existing call is earlier today in UTC', () => {
    // Call issued at 01:00 UTC on Dec 6
    const existing = [makeCall({ ticker: 'AAPLc', id: 'AAPLc-20261206', issuedAt: '2026-12-06T01:00:00.000Z' })];
    // New call at 23:00 UTC on Dec 6 (same day in UTC)
    const candidates = ['AAPLc'];
    
    const result = filterCallsByDailyLimits(existing, candidates, new Date('2026-12-06T23:00:00.000Z'));
    
    expect(result.allowedTickers).toEqual([]);
    expect(result.skippedTickers).toEqual(['AAPLc']);
  });
});
