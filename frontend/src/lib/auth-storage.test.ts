import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_STORAGE_KEY,
  authFromLogin,
  clearAuth,
  loadAuth,
  saveAuth,
  type Auth,
} from './auth-storage';

const NOW = new Date('2026-12-12T10:00:00Z');
const user = { id: 7, email: 'claire@example.com', role: 'user' } as const;
const auth: Auth = { token: 'abc.def.ghi', user, expiresAt: NOW.getTime() + 60 * 60 * 1000 };

afterEach(() => {
  vi.restoreAllMocks();
});

describe('authFromLogin', () => {
  it('builds the stored object from the login response', () => {
    const response = { access_token: 'tok', token_type: 'bearer', expires_in: 3600, user };
    expect(authFromLogin(response, NOW)).toEqual({
      token: 'tok',
      user,
      expiresAt: NOW.getTime() + 3600 * 1000,
    });
  });
});

describe('auth storage', () => {
  it('returns nothing when no one is signed in', () => {
    expect(loadAuth(NOW)).toBeNull();
  });

  it('keeps one object under one key and reads it back', () => {
    saveAuth(auth);
    expect(Object.keys(localStorage)).toEqual([AUTH_STORAGE_KEY]);
    expect(loadAuth(NOW)).toEqual(auth);
  });

  it('keeps a session that is still one millisecond from expiry', () => {
    saveAuth({ ...auth, expiresAt: NOW.getTime() + 1 });
    expect(loadAuth(NOW)).not.toBeNull();
  });

  it('drops a session that expires exactly now and removes it from storage', () => {
    saveAuth({ ...auth, expiresAt: NOW.getTime() });
    expect(loadAuth(NOW)).toBeNull();
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
  });

  it('drops an expired session and removes it from storage', () => {
    saveAuth({ ...auth, expiresAt: NOW.getTime() - 1000 });
    expect(loadAuth(NOW)).toBeNull();
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
  });

  it('drops stored text that is not JSON', () => {
    localStorage.setItem(AUTH_STORAGE_KEY, '{not json');
    expect(loadAuth(NOW)).toBeNull();
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
  });

  it.each([
    ['a missing token', { user, expiresAt: NOW.getTime() + 1000 }],
    ['an unknown role', { token: 't', user: { ...user, role: 'root' }, expiresAt: NOW.getTime() + 1000 }],
    ['an expiry that is not a number', { token: 't', user, expiresAt: 'soon' }],
    ['no user', { token: 't', expiresAt: NOW.getTime() + 1000 }],
  ])('drops stored data with %s', (_label, value) => {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(value));
    expect(loadAuth(NOW)).toBeNull();
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
  });

  it('clears the session on sign out', () => {
    saveAuth(auth);
    clearAuth();
    expect(loadAuth(NOW)).toBeNull();
  });

  it('does not crash when storage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadAuth(NOW)).toBeNull();
  });

  it('does not crash when storage cannot be written', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => saveAuth(auth)).not.toThrow();
  });
});
