import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { server } from '../test/server';
import { ApiError, createApiClient } from './api';

const BASE = 'http://api.test/api';

function client(overrides: Partial<Parameters<typeof createApiClient>[0]> = {}) {
  return createApiClient({ baseUrl: BASE, getToken: () => null, onUnauthorized: () => {}, ...overrides });
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  }
  throw new Error('Expected the request to fail');
}

afterEach(() => {
  vi.useRealTimers();
});

describe('api client requests', () => {
  it('attaches the bearer token when there is one', async () => {
    let header: string | null = 'unset';
    server.use(
      http.get(`${BASE}/events`, ({ request }) => {
        header = request.headers.get('authorization');
        return HttpResponse.json({ items: [] });
      }),
    );
    await client({ getToken: () => 'tok123' }).get('/events');
    expect(header).toBe('Bearer tok123');
  });

  it('sends no authorization header when signed out', async () => {
    let header: string | null = 'unset';
    server.use(
      http.get(`${BASE}/events`, ({ request }) => {
        header = request.headers.get('authorization');
        return HttpResponse.json({ items: [] });
      }),
    );
    await client().get('/events');
    expect(header).toBeNull();
  });

  it('sends a JSON body and returns the parsed JSON reply', async () => {
    let received: unknown;
    let contentType: string | null = null;
    server.use(
      http.post(`${BASE}/events/4/book`, async ({ request }) => {
        received = await request.json();
        contentType = request.headers.get('content-type');
        return HttpResponse.json({ id: 9, tickets: 2 }, { status: 201 });
      }),
    );
    const result = await client().post('/events/4/book', { tickets: 2 });
    expect(received).toEqual({ tickets: 2 });
    expect(contentType).toContain('application/json');
    expect(result).toEqual({ id: 9, tickets: 2 });
  });

  it('puts query values in the URL and skips empty ones', async () => {
    let search = '';
    server.use(
      http.get(`${BASE}/events/search`, ({ request }) => {
        search = new URL(request.url).search;
        return HttpResponse.json({ items: [] });
      }),
    );
    await client().get('/events/search', { query: { q: 'jazz hall', category: '', price_min: undefined } });
    expect(search).toBe('?q=jazz+hall');
  });

  it('returns nothing for a 204 reply', async () => {
    server.use(http.delete(`${BASE}/events/3`, () => new HttpResponse(null, { status: 204 })));
    await expect(client().delete('/events/3')).resolves.toBeUndefined();
  });

  it('supports PUT with a body', async () => {
    let received: unknown;
    server.use(
      http.put(`${BASE}/events/3`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json({ id: 3 });
      }),
    );
    await client().put('/events/3', { name: 'New name' });
    expect(received).toEqual({ name: 'New name' });
  });
});

describe('api client errors', () => {
  it('parses the standard error body', async () => {
    const fields = [{ field: 'email', message: 'Enter a valid email address.' }];
    server.use(
      http.post(`${BASE}/auth/register`, () =>
        HttpResponse.json({ code: 'VALIDATION', message: 'Check the highlighted fields.', fields }, { status: 422 }),
      ),
    );
    const error = await failure(client().post('/auth/register', {}));
    expect(error.status).toBe(422);
    expect(error.code).toBe('VALIDATION');
    expect(error.message).toBe('Check the highlighted fields.');
    expect(error.fields).toEqual(fields);
  });

  it('keeps the seats left from a not-enough-seats error', async () => {
    server.use(
      http.post(`${BASE}/events/1/book`, () =>
        HttpResponse.json(
          { code: 'INSUFFICIENT_SEATS', message: 'Not enough seats.', details: { seats_available: 3 } },
          { status: 409 },
        ),
      ),
    );
    const error = await failure(client().post('/events/1/book', { tickets: 9 }));
    expect(error.code).toBe('INSUFFICIENT_SEATS');
    expect(error.details).toEqual({ seats_available: 3 });
  });

  it('falls back to a generic error when the body is not the standard shape', async () => {
    server.use(http.get(`${BASE}/events`, () => HttpResponse.json({ detail: 'oops' }, { status: 500 })));
    const error = await failure(client().get('/events'));
    expect(error.status).toBe(500);
    expect(error.code).toBe('INTERNAL');
    expect(error.message).toBe('Something went wrong on our side. Try again in a moment.');
  });

  it('falls back to a generic error when the body is not JSON, such as a proxy error page', async () => {
    server.use(
      http.get(`${BASE}/events`, () => new HttpResponse('<html>Bad gateway</html>', { status: 502 })),
    );
    const error = await failure(client().get('/events'));
    expect(error.status).toBe(502);
    expect(error.code).toBe('INTERNAL');
  });

  it('reports a network failure as NETWORK with status 0', async () => {
    server.use(http.get(`${BASE}/events`, () => HttpResponse.error()));
    const error = await failure(client().get('/events'));
    expect(error.status).toBe(0);
    expect(error.code).toBe('NETWORK');
    expect(error.message).toBe("Can't reach the server. Check your connection and try again.");
  });

  it('gives up after 15 seconds and reports TIMEOUT', async () => {
    vi.useFakeTimers();
    const hangingFetch = (_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    const pending = failure(client({ fetch: hangingFetch as typeof fetch }).get('/events'));
    await vi.advanceTimersByTimeAsync(14_999);
    let settled = false;
    void pending.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const error = await pending;
    expect(error.code).toBe('TIMEOUT');
    expect(error.status).toBe(0);
  });
});

describe('api client sessions', () => {
  const unauthenticated = () =>
    HttpResponse.json({ code: 'UNAUTHENTICATED', message: 'Sign in again.' }, { status: 401 });

  it('tells the app once when the token is rejected, and still fails the request', async () => {
    server.use(http.get(`${BASE}/bookings/me`, unauthenticated));
    const onUnauthorized = vi.fn();
    const error = await failure(client({ getToken: () => 'old', onUnauthorized }).get('/bookings/me'));
    expect(error.code).toBe('UNAUTHENTICATED');
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('does not treat wrong login details as an expired session', async () => {
    server.use(
      http.post(`${BASE}/auth/login`, () =>
        HttpResponse.json({ code: 'INVALID_CREDENTIALS', message: 'Wrong email or password.' }, { status: 401 }),
      ),
    );
    const onUnauthorized = vi.fn();
    const error = await failure(client({ onUnauthorized }).post('/auth/login', { email: 'a@b.co', password: 'x' }));
    expect(error.code).toBe('INVALID_CREDENTIALS');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('does not fire for a 401 when no token was sent', async () => {
    server.use(http.get(`${BASE}/events`, unauthenticated));
    const onUnauthorized = vi.fn();
    await failure(client({ getToken: () => null, onUnauthorized }).get('/events'));
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('does not fire for a 403', async () => {
    server.use(
      http.post(`${BASE}/events`, () =>
        HttpResponse.json({ code: 'FORBIDDEN', message: 'Admins only.' }, { status: 403 }),
      ),
    );
    const onUnauthorized = vi.fn();
    await failure(client({ getToken: () => 'tok', onUnauthorized }).post('/events', {}));
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
