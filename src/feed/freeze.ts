import { writeFileSync } from 'fs';
import { Call } from '../calls/schema.js';
import { NavReading, ResolutionResult, ResolutionStatus, resolveCall } from '../calls/resolution.js';

/**
 * Resolution freeze (fix 8 Des 2026): once a call reaches a terminal
 * status, its resolution is persisted to data/calls.json and NEVER
 * recomputed on later builds. The bug was that build.ts recomputed every
 * call from latestRoundData() (one reading) on each build, so
 * resolutionNav drifted whenever a new NAV round landed.
 *
 * Terminal = CORRECT | INCORRECT | PUSH | VOID. OPEN is not terminal:
 * an OPEN call is recomputed on every build until it resolves.
 */

export const TERMINAL_STATUSES: readonly ResolutionStatus[] = [
  'CORRECT',
  'INCORRECT',
  'PUSH',
  'VOID'
];

export interface StoredCall extends Call {
  resolution?: ResolutionResult;
}

export function isTerminalStatus(status: ResolutionStatus | undefined): boolean {
  return status !== undefined && (TERMINAL_STATUSES as readonly string[]).includes(status);
}

export function isTerminalResolution(resolution: ResolutionResult | undefined): boolean {
  return isTerminalStatus(resolution?.status);
}

export interface FreezeDecision {
  /** Resolution to publish for this call in this build. */
  resolution: ResolutionResult;
  /**
   * True when this build newly resolved the call (it had no stored
   * terminal resolution and resolveCall() just returned a terminal one).
   * The caller must persist the call so the next build reuses it.
   */
  newlyTerminal: boolean;
}

/**
 * Resolve one stored call honouring the freeze.
 *
 * - Stored terminal resolution: returned as-is, readings ignored
 *   (a new reading can never move a frozen resolutionNav).
 * - Otherwise: resolveCall() over the given readings; if the result is
 *   terminal, the caller must persist it (see newlyTerminal).
 * - Example calls are handled by the caller (always OPEN); this function
 *   assumes a real call.
 */
export function resolveWithFreeze(
  stored: StoredCall,
  readings: NavReading[]
): FreezeDecision {
  if (isTerminalResolution(stored.resolution)) {
    return { resolution: stored.resolution as ResolutionResult, newlyTerminal: false };
  }
  const resolution = resolveCall(stored, readings);
  return { resolution, newlyTerminal: isTerminalResolution(resolution) };
}

/**
 * Persist stored calls (with their frozen resolutions) to data/calls.json.
 * Only the calls array is written; example calls are never stored here.
 */
export function saveStoredCalls(calls: StoredCall[], callsPath: string): void {
  writeFileSync(callsPath, JSON.stringify(calls, null, 2));
}
