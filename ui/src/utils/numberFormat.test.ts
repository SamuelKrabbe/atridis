import { describe, expect, it } from 'vitest';
import { isFilled } from '@/utils/numberFormat';

describe('isFilled', () => {
  it('accepts finite numbers, zero included', () => {
    expect(isFilled(0)).toBe(true);
    expect(isFilled(-1.5)).toBe(true);
  });

  it('rejects the values an empty field leaves behind', () => {
    expect(isFilled(NaN)).toBe(false);
    expect(isFilled(null)).toBe(false);
    expect(isFilled(undefined)).toBe(false);
    expect(isFilled(Infinity)).toBe(false);
    expect(isFilled('3')).toBe(false);
  });
});
