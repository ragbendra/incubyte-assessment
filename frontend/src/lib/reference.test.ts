import { describe, expect, it } from 'vitest';
import { formatReference } from './format';

describe('formatReference', () => {
  it('pads the booking id to six digits after BK-', () => {
    expect(formatReference(42)).toBe('BK-000042');
    expect(formatReference(1)).toBe('BK-000001');
  });

  it('never cuts an id that is longer than six digits', () => {
    expect(formatReference(1234567)).toBe('BK-1234567');
  });
});
