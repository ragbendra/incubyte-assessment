export interface NamedFieldError {
  field: string;
  message: string;
}

/** FastAPI validation errors use `loc` and `msg`; named fields remain supported for API callers. */
export interface LocatedFieldError {
  loc: string[];
  msg: string;
}

export type FieldError = NamedFieldError | LocatedFieldError;

/** Every failed request becomes one of these, whether the server answered or not. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: FieldError[];
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    extra: { fields?: FieldError[]; details?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = extra.fields;
    this.details = extra.details;
  }
}

const MESSAGES = {
  NETWORK: "Can't reach the server. Check your connection and try again.",
  TIMEOUT: 'The server took too long to respond. Try again.',
  INTERNAL: 'Something went wrong on our side. Try again in a moment.',
} as const;

export interface ApiClientOptions {
  baseUrl: string;
  getToken: () => string | null;
  /** Called when the server rejects the token we sent (an expired or invalid session). */
  onUnauthorized: () => void;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface RequestOptions {
  query?: Record<string, string | undefined>;
}

export interface ApiClient {
  get<T = unknown>(path: string, options?: RequestOptions): Promise<T>;
  post<T = unknown>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  put<T = unknown>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  delete<T = unknown>(path: string, options?: RequestOptions): Promise<T>;
}

function buildUrl(baseUrl: string, path: string, query?: RequestOptions['query']): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== '') params.set(key, value);
  }
  const search = params.toString();
  return `${baseUrl.replace(/\/$/, '')}${path}${search ? `?${search}` : ''}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toApiError(status: number, body: unknown): ApiError {
  if (isRecord(body) && typeof body.code === 'string' && typeof body.message === 'string') {
    return new ApiError(status, body.code, body.message, {
      fields: Array.isArray(body.fields) ? (body.fields as FieldError[]) : undefined,
      details: isRecord(body.details) ? body.details : undefined,
    });
  }
  return new ApiError(status, 'INTERNAL', MESSAGES.INTERNAL);
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const timeoutMs = options.timeoutMs ?? 15_000;

  async function request<T>(method: string, path: string, body?: unknown, extra?: RequestOptions): Promise<T> {
    const token = options.getToken();
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
      let response: Response;
      let text: string;
      try {
        response = await doFetch(buildUrl(options.baseUrl, path, extra?.query), {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal,
        });
        text = await response.text();
      } catch {
        throw timedOut
          ? new ApiError(0, 'TIMEOUT', MESSAGES.TIMEOUT)
          : new ApiError(0, 'NETWORK', MESSAGES.NETWORK);
      }

      let parsed: unknown;
      if (text !== '') {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = undefined;
        }
      }

      if (!response.ok) {
        const error = toApiError(response.status, parsed);
        if (response.status === 401 && token && error.code !== 'INVALID_CREDENTIALS') {
          options.onUnauthorized();
        }
        throw error;
      }
      if (response.status === 204 || text === '') return undefined as T;
      if (parsed === undefined) throw new ApiError(response.status, 'INTERNAL', MESSAGES.INTERNAL);
      return parsed as T;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    get: (path, extra) => request('GET', path, undefined, extra),
    post: (path, body, extra) => request('POST', path, body, extra),
    put: (path, body, extra) => request('PUT', path, body, extra),
    delete: (path, extra) => request('DELETE', path, undefined, extra),
  };
}
