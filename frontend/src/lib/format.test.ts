import { describe, expect, it } from 'vitest';
import {
  formatDateTime,
  formatDayHeading,
  formatMoney,
  formatTime,
  formatTimezone,
  minorToString,
  toMinorUnits,
  totalPrice,
} from './format';

describe('toMinorUnits', () => {
  it.each([
    ['34.00', 3400],
    ['34.1', 3410],
    ['34', 3400],
    ['0', 0],
    ['0.05', 5],
    ['9999999.99', 999999999],
  ])('reads %s as %i minor units', (input, expected) => {
    expect(toMinorUnits(input)).toBe(expected);
  });

  it.each(['', ' ', 'abc', '-1', '1.234', '12345678', '1e3', '.5', '5.', '1,000'])(
    'rejects %j',
    (input) => {
      expect(toMinorUnits(input)).toBeNull();
    },
  );
});

describe('minorToString', () => {
  it.each([
    [3410, '34.10'],
    [5, '0.05'],
    [0, '0.00'],
    [999999999, '9999999.99'],
  ])('writes %i as %s', (minor, expected) => {
    expect(minorToString(minor)).toBe(expected);
  });
});

describe('totalPrice', () => {
  it('multiplies in whole minor units so 0.10 x 3 is exactly 0.30', () => {
    expect(totalPrice('0.10', 3)).toBe('0.30');
  });

  it('gives a two-place string for a normal booking', () => {
    expect(totalPrice('34.00', 2)).toBe('68.00');
  });

  it('refuses a price that is not money', () => {
    expect(() => totalPrice('abc', 2)).toThrow();
  });
});

describe('formatMoney', () => {
  it('uses the given currency with two places', () => {
    expect(formatMoney('34.00', 'INR')).toBe('₹34.00');
    expect(formatMoney('25', 'USD')).toBe('$25.00');
  });

  it('shows a zero price as Free', () => {
    expect(formatMoney('0', 'INR')).toBe('Free');
    expect(formatMoney('0.00', 'INR')).toBe('Free');
  });

  it('groups thousands without losing the pence', () => {
    expect(formatMoney('1234567.50', 'INR')).toBe('₹1,234,567.50');
  });
});

describe('date and time formatting', () => {
  // 2026-12-11T05:30:00Z is 21:30 on Thu 10 Dec in Los Angeles (GMT-08).
  const LA = { timeZone: 'America/Los_Angeles' };

  it('shows time on a 24-hour clock in the chosen timezone', () => {
    expect(formatTime('2026-12-11T05:30:00Z', LA)).toBe('21:30');
    expect(formatTime('2026-12-10T05:30:00Z', { timeZone: 'Asia/Kathmandu' })).toBe('11:15');
  });

  it('writes midnight as 00:00, never 24:00', () => {
    expect(formatTime('2026-12-10T18:15:00Z', { timeZone: 'Asia/Kathmandu' })).toBe('00:00');
  });

  it('labels the timezone as GMT with a two-digit offset', () => {
    const at = '2026-12-11T05:30:00Z';
    expect(formatTimezone(at, LA)).toBe('GMT-08');
    expect(formatTimezone(at, { timeZone: 'Asia/Kathmandu' })).toBe('GMT+05:45');
    expect(formatTimezone(at, { timeZone: 'Asia/Kolkata' })).toBe('GMT+05:30');
    expect(formatTimezone(at, { timeZone: 'UTC' })).toBe('GMT');
  });

  it('follows daylight saving for the date being shown', () => {
    expect(formatTimezone('2026-07-11T05:30:00Z', LA)).toBe('GMT-07');
  });

  it('formats a full date and time with weekday, 24-hour time and timezone', () => {
    expect(formatDateTime('2026-12-11T05:30:00Z', LA)).toBe('Thu 10 Dec 2026, 21:30 GMT-08');
  });

  it('moves to the next day when the local time crosses midnight', () => {
    expect(formatDateTime('2026-12-10T19:00:00Z', { timeZone: 'Asia/Kathmandu' })).toBe(
      'Fri 11 Dec 2026, 00:45 GMT+05:45',
    );
  });

  it('formats a day heading for grouping events by local day', () => {
    expect(formatDayHeading('2026-12-11T05:30:00Z', LA)).toBe('Thu 10 Dec 2026');
  });

  it('defaults to the browser timezone when none is given', () => {
    // The test run is pinned to Asia/Kathmandu.
    expect(formatTime('2026-12-10T05:30:00Z')).toBe('11:15');
  });
});
