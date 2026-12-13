/**
 * Only internal paths may be used as a post-login destination: they start with a single "/",
 * and contain no backslashes or control characters (browsers treat "/\host" and "/<tab>/host" as "//host").
 */
export function safeRedirectPath(value: string | null | undefined, fallback = '/events'): string {
  if (typeof value !== 'string') return fallback;
  if (!value.startsWith('/') || value.startsWith('//')) return fallback;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 0x5c || code < 0x20 || code === 0x7f) return fallback;
  }
  return value;
}
