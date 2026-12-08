import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { VERIFIED_FEEDS } from '../../clients/chainlink.js';
import { NavReading, ResolutionResult } from '../../calls/resolution.js';
import { Call } from '../../calls/schema.js';
import {
  StoredCall,
  isTerminalResolution,
  isTerminalStatus,
  resolveWithFreeze,
  saveStoredCalls
} from '../freeze.js';

function createCall(overrides: Partial<Call> = {}): Call {
  return {
    id: 'AAPLc-20261206',
    ticker: 'AAPLc',
    tokenAddress: VERIFIED_FEEDS.AAPLc.tokenAddress,
    feedAddress: VERIFIED_FEEDS.AAPLc.feedAddress,
    direction: 'UP',
    issuedAt: '2026-12-06T07:25:03.469Z',
    navAtIssue: 346.13313969,
    horizonHours: 24,
    confidence: 0.62,
    reasoning: 'Test call',
    signature: '0x1234',
    ...overrides
  };
}

function createReading(nav: number, updatedAt: number, roundId: bigint = 1n): NavReading {
  return {
    nav,
    updatedAt,
    roundId,
    feedAddress: VERIFIED_FEEDS.AAPLc.feedAddress
  };
}

const ISSUE_MS = new Date('2026-12-06T07:25:03.469Z').getTime();
// First fresh reading at/after the 24h horizon.
const RESOLUTION_READING = createReading(350.0, Math.floor((ISSUE_MS + 25 * 3600 * 1000) / 1000), 2n);
// A LATER reading with a different NAV (what latestRoundData would return
// on a subsequent build): must never move a frozen resolution.
const LATER_READING = createReading(300.0, Math.floor((ISSUE_MS + 49 * 3600 * 1000) / 1000), 3n);

describe('resolution freeze (fix 8 Des 2026)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T10:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('(i) stored terminal resolution is reused even when new readings differ', () => {
    const frozen: ResolutionResult = {
      status: 'CORRECT',
      resolutionNav: 350.0,
      resolutionAt: new Date(RESOLUTION_READING.updatedAt * 1000).toISOString(),
      evidence: {
        feedAddress: VERIFIED_FEEDS.AAPLc.feedAddress,
        roundId: '2',
        updatedAt: RESOLUTION_READING.updatedAt,
        basescanUrl: 'https://basescan.org/address/0xabc#readContract'
      }
    };
    const stored: StoredCall = { ...createCall(), resolution: frozen };

    const { resolution, newlyTerminal } = resolveWithFreeze(stored, [LATER_READING]);

    expect(newlyTerminal).toBe(false);
    expect(resolution).toEqual(frozen);
    expect(resolution.resolutionNav).toBe(350.0);
  });

  it('(i) every terminal status is frozen, OPEN is not', () => {
    for (const status of ['CORRECT', 'INCORRECT', 'PUSH', 'VOID'] as const) {
      expect(isTerminalStatus(status)).toBe(true);
      expect(isTerminalResolution({ status })).toBe(true);
    }
    expect(isTerminalStatus('OPEN')).toBe(false);
    expect(isTerminalResolution({ status: 'OPEN' })).toBe(false);
    expect(isTerminalResolution(undefined)).toBe(false);
  });

  it('(i) two builds with different latest readings give identical resolutions for a frozen call', () => {
    const stored: StoredCall = {
      ...createCall(),
      resolution: { status: 'INCORRECT', resolutionNav: 340.0 }
    };
    const first = resolveWithFreeze(stored, [RESOLUTION_READING]);
    const second = resolveWithFreeze(stored, [LATER_READING]);
    expect(second.resolution).toEqual(first.resolution);
    expect(second.newlyTerminal).toBe(false);
  });

  it('(ii) a newly-terminal call is persisted to data/calls.json', () => {
    const dir = mkdtempSync(join(tmpdir(), 'call-desk-freeze-'));
    try {
      const callsPath = join(dir, 'calls.json');
      const stored: StoredCall[] = [createCall()];
      writeFileSync(callsPath, JSON.stringify(stored, null, 2));

      const first = stored[0];
      expect(first).toBeDefined();
      const { resolution, newlyTerminal } = resolveWithFreeze(first as StoredCall, [RESOLUTION_READING]);
      expect(newlyTerminal).toBe(true);
      expect(resolution.status).toBe('CORRECT');
      expect(resolution.resolutionNav).toBe(350.0);

      (first as StoredCall).resolution = resolution;
      saveStoredCalls(stored, callsPath);

      const reloaded = JSON.parse(readFileSync(callsPath, 'utf-8')) as StoredCall[];
      expect(reloaded).toHaveLength(1);
      const reloadedFirst = reloaded[0] as StoredCall;
      expect(reloadedFirst.resolution?.status).toBe('CORRECT');
      expect(reloadedFirst.resolution?.resolutionNav).toBe(350.0);
      // Persisting must not damage the call itself (live-run.ts compat).
      expect(reloadedFirst.id).toBe('AAPLc-20261206');
      expect(reloadedFirst.signature).toBe('0x1234');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('(iii) an OPEN call can still resolve on a later build', () => {
    const stored: StoredCall = { ...createCall(), resolution: { status: 'OPEN' } };
    const { resolution, newlyTerminal } = resolveWithFreeze(stored, [RESOLUTION_READING]);
    expect(resolution.status).toBe('CORRECT');
    expect(resolution.resolutionNav).toBe(350.0);
    expect(newlyTerminal).toBe(true);
  });

  it('(iii) a call with no fresh reading stays OPEN (not frozen, not voided early)', () => {
    const stored: StoredCall = { ...createCall() };
    const stale = createReading(346.13313969, Math.floor(ISSUE_MS / 1000), 1n);
    const { resolution, newlyTerminal } = resolveWithFreeze(stored, [stale]);
    // Fake clock is issue+50h: inside the 48-72h window, still OPEN.
    expect(resolution.status).toBe('OPEN');
    expect(newlyTerminal).toBe(false);
  });
});
