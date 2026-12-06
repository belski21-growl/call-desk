import { describe, it, expect } from 'vitest';
import { validateCall, validateCallList, generateCallId, Call, Direction } from '../schema.js';
import { VERIFIED_FEEDS } from '../../clients/chainlink.js';

function createValidCall(overrides: Partial<Call> = {}): Call {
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
    reasoning: 'Test reasoning',
    signature: '0x1234',
    ...overrides
  };
}

describe('validateCall', () => {
  it('accepts valid call', () => {
    const call = createValidCall();
    expect(validateCall(call)).toBe(true);
  });
  
  it('rejects missing id', () => {
    const call = createValidCall({ id: '' });
    expect(validateCall(call)).toBe(false);
  });
  
  it('rejects invalid direction', () => {
    const call = createValidCall({ direction: 'SIDEWAYS' as Direction });
    expect(validateCall(call)).toBe(false);
  });
  
  it('rejects confidence out of range', () => {
    expect(validateCall(createValidCall({ confidence: -0.1 }))).toBe(false);
    expect(validateCall(createValidCall({ confidence: 1.1 }))).toBe(false);
  });
  
  it('rejects invalid navAtIssue', () => {
    expect(validateCall(createValidCall({ navAtIssue: 0 }))).toBe(false);
    expect(validateCall(createValidCall({ navAtIssue: -1 }))).toBe(false);
    expect(validateCall(createValidCall({ navAtIssue: NaN }))).toBe(false);
  });
  
  it('rejects unparseable issuedAt', () => {
    expect(validateCall(createValidCall({ issuedAt: 'not-a-date' }))).toBe(false);
  });
  
  it('rejects invalid addresses', () => {
    expect(validateCall(createValidCall({ tokenAddress: '0xinvalid' }))).toBe(false);
    expect(validateCall(createValidCall({ feedAddress: '0xshort' }))).toBe(false);
  });
  
  it('rejects wrong horizonHours', () => {
    expect(validateCall(createValidCall({ horizonHours: 12 } as unknown as Partial<Call>))).toBe(false);
  });
  
  it('rejects empty reasoning', () => {
    expect(validateCall(createValidCall({ reasoning: '' }))).toBe(false);
  });
  
  it('rejects empty signature', () => {
    expect(validateCall(createValidCall({ signature: '' }))).toBe(false);
  });
});

describe('validateCallList', () => {
  it('accepts valid list with one per ticker per day', () => {
    const calls = [
      createValidCall({ id: 'AAPLc-20261204', ticker: 'AAPLc' }),
      createValidCall({ id: 'NVDAc-20261204', ticker: 'NVDAc' }),
      createValidCall({ id: 'METAc-20261204', ticker: 'METAc' }),
      createValidCall({ id: 'GOOGLc-20261204', ticker: 'GOOGLc' }),
    ];
    
    const result = validateCallList(calls);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });
  
  it('rejects duplicate ticker on same day', () => {
    const calls = [
      createValidCall({ id: 'AAPLc-20261204', ticker: 'AAPLc' }),
      createValidCall({ id: 'AAPLc-20261204-2', ticker: 'AAPLc' }),
    ];
    
    const result = validateCallList(calls);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('Duplicate'))).toBe(true);
  });
  
  it('rejects more than 4 calls per day', () => {
    const calls = [
      createValidCall({ id: 'AAPLc-20261204', ticker: 'AAPLc' }),
      createValidCall({ id: 'NVDAc-20261204', ticker: 'NVDAc' }),
      createValidCall({ id: 'METAc-20261204', ticker: 'METAc' }),
      createValidCall({ id: 'GOOGLc-20261204', ticker: 'GOOGLc' }),
      createValidCall({ id: 'AAPLc-20261204-2', ticker: 'AAPLc', issuedAt: '2026-12-04T13:00:00.000Z' }),
    ];
    
    const result = validateCallList(calls);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('More than 4'))).toBe(true);
  });
  
  it('allows same ticker on different days', () => {
    const calls = [
      createValidCall({ id: 'AAPLc-20261204', ticker: 'AAPLc', issuedAt: '2026-12-04T12:00:00.000Z' }),
      createValidCall({ id: 'AAPLc-20261205', ticker: 'AAPLc', issuedAt: '2026-12-05T12:00:00.000Z' }),
    ];
    
    const result = validateCallList(calls);
    expect(result.valid).toBe(true);
  });
});

describe('generateCallId', () => {
  it('generates consistent ID from ticker and date', () => {
    const id = generateCallId('AAPLc', '2026-12-04T12:00:00.000Z');
    expect(id).toBe('AAPLc-20261204');
  });
  
  it('handles different times on same day', () => {
    const id1 = generateCallId('NVDAc', '2026-12-04T00:00:00.000Z');
    const id2 = generateCallId('NVDAc', '2026-12-04T23:59:59.999Z');
    expect(id1).toBe(id2);
    expect(id1).toBe('NVDAc-20261204');
  });
});
