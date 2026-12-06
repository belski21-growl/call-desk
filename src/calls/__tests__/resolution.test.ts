import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resolveCall, navDataToReading, ResolutionStatus } from '../resolution.js';
import { Call, Direction } from '../schema.js';
import { VERIFIED_FEEDS } from '../../clients/chainlink.js';

function createCall(overrides: Partial<Call> = {}): Call {
  const baseCall: Call = {
    id: 'AAPLc-20261204',
    ticker: 'AAPLc',
    tokenAddress: VERIFIED_FEEDS.AAPLc.tokenAddress,
    feedAddress: VERIFIED_FEEDS.AAPLc.feedAddress,
    direction: 'UP',
    issuedAt: '2026-12-04T12:00:00.000Z',
    navAtIssue: 346.13,
    horizonHours: 24,
    confidence: 0.65,
    reasoning: 'Test call',
    signature: '0x1234'
  };
  return { ...baseCall, ...overrides };
}

function createReading(nav: number, updatedAt: number, roundId: bigint = 1n): ReturnType<typeof navDataToReading> {
  return {
    nav,
    updatedAt,
    roundId,
    feedAddress: VERIFIED_FEEDS.AAPLc.feedAddress
  };
}

describe('resolution', () => {
  const issueTime = new Date('2026-12-04T12:00:00.000Z').getTime();
  const issueReading = createReading(346.13, Math.floor(issueTime / 1000));

  // resolveCall reads the REAL clock (Date.now) for the OPEN/VOID boundary,
  // so freeze time at issue+30h (inside the 24-48h grace window). Without
  // this, the OPEN tests go VOID once real time passes 7 Dec 12:00 UTC.
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T18:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  
  it('resolves CORRECT when UP and NAV increases', () => {
    const call = createCall({ direction: 'UP', navAtIssue: 346.13 });
    const resolutionReading = createReading(350.00, Math.floor((issueTime + 25 * 3600 * 1000) / 1000), 2n);
    
    const result = resolveCall(call, [issueReading, resolutionReading]);
    
    expect(result.status).toBe('CORRECT');
    expect(result.resolutionNav).toBe(350.00);
    expect(result.evidence).toBeDefined();
  });
  
  it('resolves INCORRECT when UP and NAV decreases', () => {
    const call = createCall({ direction: 'UP', navAtIssue: 346.13 });
    const resolutionReading = createReading(340.00, Math.floor((issueTime + 25 * 3600 * 1000) / 1000), 2n);
    
    const result = resolveCall(call, [issueReading, resolutionReading]);
    
    expect(result.status).toBe('INCORRECT');
  });
  
  it('resolves CORRECT when DOWN and NAV decreases', () => {
    const call = createCall({ direction: 'DOWN', navAtIssue: 346.13 });
    const resolutionReading = createReading(340.00, Math.floor((issueTime + 25 * 3600 * 1000) / 1000), 2n);
    
    const result = resolveCall(call, [issueReading, resolutionReading]);
    
    expect(result.status).toBe('CORRECT');
  });
  
  it('resolves PUSH when NAV unchanged', () => {
    const call = createCall({ direction: 'UP', navAtIssue: 346.13 });
    const resolutionReading = createReading(346.13, Math.floor((issueTime + 25 * 3600 * 1000) / 1000), 2n);
    
    const result = resolveCall(call, [issueReading, resolutionReading]);
    
    expect(result.status).toBe('PUSH');
  });
  
  it('returns OPEN when no fresh reading at 24h (stale NAV)', () => {
    const call = createCall({ direction: 'UP', navAtIssue: 346.13 });
    const staleReading = createReading(346.13, Math.floor(issueTime / 1000), 1n);
    
    const result = resolveCall(call, [staleReading]);
    
    expect(result.status).toBe('OPEN');
  });
  
  it('returns OPEN during 24-48h grace period', () => {
    // Frozen clock (beforeEach) is issue+30h, inside the grace window.
    const call = createCall({ direction: 'UP', navAtIssue: 346.13 });

    const result = resolveCall(call, [issueReading]);

    expect(result.status).toBe('OPEN');
  });
  
  it('returns VOID after 72h with no fresh reading', () => {
    const call = createCall({ 
      direction: 'UP', 
      navAtIssue: 346.13,
      issuedAt: new Date(issueTime - 80 * 3600 * 1000).toISOString()
    });
    const staleReading = createReading(346.13, Math.floor((issueTime - 80 * 3600 * 1000) / 1000), 1n);
    
    const result = resolveCall(call, [staleReading]);
    
    expect(result.status).toBe('VOID');
  });
  
  it('ignores readings with same or older updatedAt (not fresh)', () => {
    const call = createCall({ direction: 'UP', navAtIssue: 346.13 });
    const sameTimeReading = createReading(350.00, Math.floor(issueTime / 1000), 2n);
    const olderReading = createReading(350.00, Math.floor((issueTime - 3600 * 1000) / 1000), 3n);
    const freshReading = createReading(348.00, Math.floor((issueTime + 25 * 3600 * 1000) / 1000), 4n);
    
    const result = resolveCall(call, [issueReading, sameTimeReading, olderReading, freshReading]);
    
    expect(result.status).toBe('CORRECT');
    expect(result.resolutionNav).toBe(348.00);
  });
  
  it('handles weekend gap - NAV holds, only fresh reading counts', () => {
    const fridayClose = new Date('2026-12-05T21:00:00.000Z').getTime();
    const call = createCall({ 
      direction: 'UP', 
      navAtIssue: 346.13,
      issuedAt: new Date(fridayClose - 24 * 3600 * 1000).toISOString()
    });
    // Friday reading lands 1h BEFORE the 24h horizon, so it must not resolve;
    // Monday's fresh reading is the first at/after the horizon.
    const fridayReading = createReading(346.13, Math.floor((fridayClose - 3600 * 1000) / 1000), 10n);
    const mondayReading = createReading(352.00, Math.floor((fridayClose + 72 * 3600 * 1000) / 1000), 11n);
    
    const result = resolveCall(call, [fridayReading, mondayReading]);
    
    expect(result.status).toBe('CORRECT');
    expect(result.resolutionNav).toBe(352.00);
  });
});

describe('navDataToReading', () => {
  it('converts NavData to reading format', () => {
    const navData = {
      answer: 346.13,
      updatedAt: 1733337600,
      roundId: 12345n,
      feedAddress: VERIFIED_FEEDS.AAPLc.feedAddress
    };
    
    const reading = navDataToReading(navData);
    
    expect(reading.nav).toBe(346.13);
    expect(reading.updatedAt).toBe(1733337600);
    expect(reading.roundId).toBe(12345n);
    expect(reading.feedAddress).toBe(VERIFIED_FEEDS.AAPLc.feedAddress);
  });
});
