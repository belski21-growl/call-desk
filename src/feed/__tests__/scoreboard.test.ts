import { describe, it, expect } from 'vitest';
import { calculateScoreboard } from '../scoreboard.js';
import { Call } from '../../calls/schema.js';
import { ResolutionResult, ResolutionStatus } from '../../calls/resolution.js';
import { VERIFIED_FEEDS } from '../../clients/chainlink.js';

function createCall(overrides: Partial<Call> = {}): Call {
  return {
    id: 'AAPLc-20261204',
    ticker: 'AAPLc',
    tokenAddress: VERIFIED_FEEDS.AAPLc.tokenAddress,
    feedAddress: VERIFIED_FEEDS.AAPLc.feedAddress,
    direction: 'UP',
    issuedAt: '2026-12-04T12:00:00.000Z',
    navAtIssue: 346.13,
    horizonHours: 24,
    confidence: 0.65,
    reasoning: 'Test',
    signature: '0x1234',
    ...overrides
  };
}

function createResolution(status: ResolutionStatus, overrides: Partial<ResolutionResult> = {}): ResolutionResult {
  return {
    status,
    resolutionNav: 350.00,
    resolutionAt: '2026-12-05T12:00:00.000Z',
    evidence: {
      feedAddress: VERIFIED_FEEDS.AAPLc.feedAddress,
      roundId: '2',
      updatedAt: 1733433600,
      basescanUrl: 'https://basescan.org/...'
    },
    ...overrides
  };
}

describe('scoreboard', () => {
  it('calculates correct win rate', () => {
    const calls = [
      { ...createCall({ id: '1', ticker: 'AAPLc' }), resolution: createResolution('CORRECT') },
      { ...createCall({ id: '2', ticker: 'AAPLc' }), resolution: createResolution('CORRECT') },
      { ...createCall({ id: '3', ticker: 'NVDAc' }), resolution: createResolution('INCORRECT') },
      { ...createCall({ id: '4', ticker: 'METAc' }), resolution: createResolution('PUSH') },
    ];
    
    const scoreboard = calculateScoreboard(calls);
    
    expect(scoreboard.total).toBe(4);
    expect(scoreboard.correct).toBe(2);
    expect(scoreboard.incorrect).toBe(1);
    expect(scoreboard.push).toBe(1);
    expect(scoreboard.winRate).toBe(2/3);
  });
  
  it('handles open calls', () => {
    const calls = [
      { ...createCall({ id: '1' }), resolution: createResolution('CORRECT') },
      { ...createCall({ id: '2' }), resolution: { status: 'OPEN' as ResolutionStatus } },
    ];
    
    const scoreboard = calculateScoreboard(calls);
    
    expect(scoreboard.open).toBe(1);
    expect(scoreboard.total).toBe(2);
  });
  
  it('handles void calls', () => {
    const calls = [
      { ...createCall({ id: '1' }), resolution: createResolution('CORRECT') },
      { ...createCall({ id: '2' }), resolution: { status: 'VOID' as ResolutionStatus } },
    ];
    
    const scoreboard = calculateScoreboard(calls);
    
    expect(scoreboard.void).toBe(1);
  });
  
  it('calculates per-stock stats', () => {
    const calls = [
      { ...createCall({ id: '1', ticker: 'AAPLc' }), resolution: createResolution('CORRECT') },
      { ...createCall({ id: '2', ticker: 'AAPLc' }), resolution: createResolution('INCORRECT') },
      { ...createCall({ id: '3', ticker: 'NVDAc' }), resolution: createResolution('CORRECT') },
    ];
    
    const scoreboard = calculateScoreboard(calls);
    
    expect(scoreboard.perStock.AAPLc!.correct).toBe(1);
    expect(scoreboard.perStock.AAPLc!.incorrect).toBe(1);
    expect(scoreboard.perStock.AAPLc!.total).toBe(2);
    expect(scoreboard.perStock.NVDAc!.correct).toBe(1);
    expect(scoreboard.perStock.NVDAc!.total).toBe(1);
  });
  
  it('calculates current streak', () => {
    const calls = [
      { ...createCall({ id: '1', issuedAt: '2026-12-01T12:00:00.000Z' }), resolution: createResolution('CORRECT') },
      { ...createCall({ id: '2', issuedAt: '2026-12-02T12:00:00.000Z' }), resolution: createResolution('CORRECT') },
      { ...createCall({ id: '3', issuedAt: '2026-12-03T12:00:00.000Z' }), resolution: createResolution('INCORRECT') },
    ];
    
    const scoreboard = calculateScoreboard(calls);
    
    expect(scoreboard.streak.current).toBe(1);
    expect(scoreboard.streak.type).toBe('LOSS');
  });
  
  it('calculates longest streak', () => {
    const calls = [
      { ...createCall({ id: '1', issuedAt: '2026-12-01T12:00:00.000Z' }), resolution: createResolution('CORRECT') },
      { ...createCall({ id: '2', issuedAt: '2026-12-02T12:00:00.000Z' }), resolution: createResolution('CORRECT') },
      { ...createCall({ id: '3', issuedAt: '2026-12-03T12:00:00.000Z' }), resolution: createResolution('CORRECT') },
      { ...createCall({ id: '4', issuedAt: '2026-12-04T12:00:00.000Z' }), resolution: createResolution('INCORRECT') },
      { ...createCall({ id: '5', issuedAt: '2026-12-05T12:00:00.000Z' }), resolution: createResolution('CORRECT') },
    ];
    
    const scoreboard = calculateScoreboard(calls);
    
    expect(scoreboard.streak.longest).toBe(3);
  });
  
  it('handles empty calls', () => {
    const scoreboard = calculateScoreboard([]);
    
    expect(scoreboard.total).toBe(0);
    expect(scoreboard.winRate).toBe(0);
    expect(scoreboard.streak.current).toBe(0);
    expect(scoreboard.streak.type).toBe('NONE');
  });
});
