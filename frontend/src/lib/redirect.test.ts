import { describe, expect, it } from 'vitest';
import { safeRedirectPath } from './redirect';

describe('safeRedirectPath', () => {
  it.each(['/events', '/my-bookings', '/my-bookings?tab=past', '/events?q=a#top', '/admin'])(
    'allows the internal path %s',
    (path) => {
      expect(safeRedirectPath(path)).toBe(path);
    },
  );

  it.each([
    ['a protocol-relative URL', '//evil.com'],
    ['an absolute URL', 'https://evil.com/events'],
    ['a javascript URL', 'javascript:alert(1)'],
    ['a data URL', 'data:text/html,hi'],
    ['a backslash trick', '/\\evil.com'],
    ['a backslash pair', '\\\\evil.com'],
    ['a tab hidden in the slashes', '/\t/evil.com'],
    ['a newline', '/events\nSet-Cookie: x=1'],
    ['a path without a leading slash', 'events'],
    ['an empty string', ''],
    ['only spaces', '   '],
  ])('rejects %s', (_label, value) => {
    expect(safeRedirectPath(value)).toBe('/events');
  });

  it('falls back when there is no value', () => {
    expect(safeRedirectPath(null)).toBe('/events');
    expect(safeRedirectPath(undefined)).toBe('/events');
  });

  it('uses the fallback it is given', () => {
    expect(safeRedirectPath('//evil.com', '/my-bookings')).toBe('/my-bookings');
  });
});
