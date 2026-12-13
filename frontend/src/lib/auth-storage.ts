import type { LoginResponse, Role, User } from './types';

export const AUTH_STORAGE_KEY = 'almanac.auth';

/** The one auth object kept in localStorage. `expiresAt` is epoch milliseconds. */
export interface Auth {
  token: string;
  user: User;
  expiresAt: number;
}

const ROLES: readonly string[] = ['user', 'admin'] satisfies Role[];

export function authFromLogin(response: LoginResponse, now: Date): Auth {
  return {
    token: response.access_token,
    user: response.user,
    expiresAt: now.getTime() + response.expires_in * 1000,
  };
}

function isAuth(value: unknown): value is Auth {
  if (typeof value !== 'object' || value === null) return false;
  const { token, user, expiresAt } = value as Record<string, unknown>;
  if (typeof token !== 'string' || token === '') return false;
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return false;
  if (typeof user !== 'object' || user === null) return false;
  const { id, email, role } = user as Record<string, unknown>;
  return typeof id === 'number' && typeof email === 'string' && typeof role === 'string' && ROLES.includes(role);
}

export function saveAuth(auth: Auth): void {
  try {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(auth));
  } catch {
    // Storage can be full or blocked. The session then lasts until the page reloads.
  }
}

export function clearAuth(): void {
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // Nothing to clear if storage is blocked.
  }
}

/** Reads the stored session. Anything expired, damaged or unreadable is dropped and removed. */
export function loadAuth(now: Date): Auth | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(AUTH_STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearAuth();
    return null;
  }
  if (!isAuth(parsed) || parsed.expiresAt <= now.getTime()) {
    clearAuth();
    return null;
  }
  return parsed;
}
