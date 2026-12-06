import { Call, Direction } from './schema.js';
import { NavData } from '../clients/chainlink.js';

export type ResolutionStatus = 'CORRECT' | 'INCORRECT' | 'PUSH' | 'OPEN' | 'VOID';

export interface ResolutionResult {
  status: ResolutionStatus;
  resolutionNav?: number;
  resolutionAt?: string;
  evidence?: {
    feedAddress: string;
    roundId: string;
    updatedAt: number;
    basescanUrl: string;
  };
}

export interface NavReading {
  nav: number;
  updatedAt: number;
  roundId: bigint;
  feedAddress: string;
}

function isFreshReading(issueReading: NavReading, candidateReading: NavReading): boolean {
  return candidateReading.updatedAt > issueReading.updatedAt;
}

function buildBasescanUrl(feedAddress: string, roundId: bigint): string {
  return `https://basescan.org/address/${feedAddress}#readContract`;
}

export function resolveCall(call: Call, navSeries: NavReading[]): ResolutionResult {
  const issuedAt = new Date(call.issuedAt).getTime();
  const horizonEnd = issuedAt + 24 * 60 * 60 * 1000;
  const graceEnd = issuedAt + 48 * 60 * 60 * 1000;
  const voidEnd = issuedAt + 72 * 60 * 60 * 1000;
  
  const issueReading: NavReading = {
    nav: call.navAtIssue,
    updatedAt: Math.floor(issuedAt / 1000),
    roundId: 0n,
    feedAddress: call.feedAddress
  };
  
  const freshReadings = navSeries
    .filter(r => r.feedAddress.toLowerCase() === call.feedAddress.toLowerCase())
    .filter(r => isFreshReading(issueReading, r))
    .sort((a, b) => a.updatedAt - b.updatedAt);
  
  const resolutionReading = freshReadings.find(r => r.updatedAt * 1000 >= horizonEnd);
  
  if (resolutionReading) {
    const resolutionNav = resolutionReading.nav;
    const diff = resolutionNav - call.navAtIssue;
    let status: ResolutionStatus;
    
    if (diff === 0) {
      status = 'PUSH';
    } else if ((diff > 0 && call.direction === 'UP') || (diff < 0 && call.direction === 'DOWN')) {
      status = 'CORRECT';
    } else {
      status = 'INCORRECT';
    }
    
    return {
      status,
      resolutionNav,
      resolutionAt: new Date(resolutionReading.updatedAt * 1000).toISOString(),
      evidence: {
        feedAddress: resolutionReading.feedAddress,
        roundId: resolutionReading.roundId.toString(),
        updatedAt: resolutionReading.updatedAt,
        basescanUrl: buildBasescanUrl(resolutionReading.feedAddress, resolutionReading.roundId)
      }
    };
  }
  
  const now = Date.now();
  
  if (now < horizonEnd) {
    return { status: 'OPEN' };
  }
  
  if (now < graceEnd) {
    return { status: 'OPEN' };
  }
  
  if (now < voidEnd) {
    return { status: 'OPEN' };
  }
  
  return { status: 'VOID' };
}

export function navDataToReading(navData: NavData): NavReading {
  return {
    nav: navData.answer,
    updatedAt: navData.updatedAt,
    roundId: navData.roundId,
    feedAddress: navData.feedAddress
  };
}
