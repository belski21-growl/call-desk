import { describe, it, expect } from 'vitest';
import { reasoningContainsNav } from '../live-run.js';

describe('reasoningContainsNav', () => {
  it('passes when reasoning quotes the exact full-precision NAV', () => {
    expect(reasoningContainsNav(
      'DEX price of 133.96 is below the Chainlink NAV of 134.07948788.',
      134.07948788
    )).toBe(true);
  });

  it('passes when reasoning quotes the NAV rounded to 2 decimals', () => {
    expect(reasoningContainsNav(
      'NAV at issue: 134.08. DEX price: 133.96.',
      134.07948788
    )).toBe(true);
  });

  it('fails when reasoning only quotes the DEX price, not the NAV', () => {
    expect(reasoningContainsNav(
      'DEX price of 133.96 with volume 26654848.71.',
      134.07948788
    )).toBe(false);
  });

  it('fails when reasoning contains no numbers', () => {
    expect(reasoningContainsNav('Momentum looks positive today.', 346.13313969)).toBe(false);
  });

  it('passes for the saved AAPLc call NAV', () => {
    expect(reasoningContainsNav(
      'DEX price of 345.7 is below Chainlink NAV of 346.13313969.',
      346.13313969
    )).toBe(true);
  });
});
