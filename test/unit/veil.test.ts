import { describe, expect, it } from 'vitest';
import { veilAmount } from '../../src/xr/mr/veil';

describe('privacy veil', () => {
  it('is off unless the address asks for it', () => {
    expect(veilAmount('')).toBeNull();
    expect(veilAmount('?graph')).toBeNull();
    expect(veilAmount('?veiled')).toBeNull();
  });
  it('reads how dark, within limits', () => {
    expect(veilAmount('?veil')).toBe(0.85);
    expect(veilAmount('?a=1&veil=0.6')).toBe(0.6);
    expect(veilAmount('?veil=2')).toBe(0.95);
    expect(veilAmount('?veil=0&x')).toBe(0.3);
  });
});
