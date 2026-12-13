import { describe, expect, it } from 'vitest';
import { fixedClock } from './clock';
import { hasStarted, isUpcoming } from './events';

const STARTS_AT = '2026-12-12T10:00:00Z';

describe('hasStarted', () => {
  it('counts the exact start moment as started', () => {
    expect(hasStarted(STARTS_AT, new Date('2026-12-12T10:00:00Z'))).toBe(true);
  });

  it('is not started one second before the start', () => {
    expect(hasStarted(STARTS_AT, new Date('2026-12-12T09:59:59Z'))).toBe(false);
  });

  it('is started one second after the start', () => {
    expect(hasStarted(STARTS_AT, new Date('2026-12-12T10:00:01Z'))).toBe(true);
  });

  it('compares instants, so a start time with an offset is read correctly', () => {
    // 15:45 at +05:45 is 10:00 UTC.
    expect(hasStarted('2026-12-12T15:45:00+05:45', new Date('2026-12-12T09:59:59Z'))).toBe(false);
    expect(hasStarted('2026-12-12T15:45:00+05:45', new Date('2026-12-12T10:00:00Z'))).toBe(true);
  });

  it('treats an unreadable start time as started so it can never be booked', () => {
    expect(hasStarted('not a date', new Date('2026-12-12T09:00:00Z'))).toBe(true);
  });

  it('reads "now" from the injected clock', () => {
    expect(hasStarted(STARTS_AT, fixedClock('2026-12-12T10:00:00Z').now())).toBe(true);
    expect(hasStarted(STARTS_AT, fixedClock('2026-12-12T09:00:00Z').now())).toBe(false);
  });
});

describe('isUpcoming', () => {
  it('is the opposite of started', () => {
    expect(isUpcoming(STARTS_AT, new Date('2026-12-12T09:59:59Z'))).toBe(true);
    expect(isUpcoming(STARTS_AT, new Date('2026-12-12T10:00:00Z'))).toBe(false);
  });
});
