import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiError, type FieldError } from '../lib/api';
import { useApi } from '../lib/api-context';
import { authFromLogin } from '../lib/auth-storage';
import { useAuth } from '../lib/auth';
import { useClock } from '../lib/clock';
import { useDocumentTitle } from '../lib/document-title';
import { formatDateTime, formatDayHeading, formatMoney, formatTimezone } from '../lib/format';
import { CURRENCY_CODE } from '../lib/config';
import { EMPTY_FILTERS, filtersToQuery, type EventFilters } from '../lib/filters';
import { hasStarted } from '../lib/events';
import { safeRedirectPath } from '../lib/redirect';
import type { Category, Event, LoginResponse, User } from '../lib/types';
import { PageHeader } from './PageHeader';
import concertImage from '../assets/images/category-concert.svg';
import conferenceImage from '../assets/images/category-conference.svg';
import sportsImage from '../assets/images/category-sports.svg';
import theatreImage from '../assets/images/category-theatre.svg';

// Stage 10 provides the screens' titles and places. Stages 11 to 15 fill them in.

function Page({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[1200px] flex-1 px-base py-2xl sm:px-xl">
      <div className="flex flex-col gap-xl">{children}</div>
    </div>
  );
}

function messageForField(fields: FieldError[] | undefined, name: string): string | undefined {
  for (const field of fields ?? []) {
    if ('field' in field && field.field === name) return field.message;
    if ('loc' in field && field.loc.at(-1) === name) return field.msg;
  }
  return undefined;
}

export function LoginPage() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const api = useApi();
  const { signIn } = useAuth();
  const clock = useClock();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const isRegister = mode === 'register';
  const screen = isRegister ? 'Create account' : 'Sign in';
  useDocumentTitle(screen);

  function selectMode(next: 'login' | 'register') {
    setMode(next);
    setShowPassword(false);
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      if (isRegister) await api.post<User>('/auth/register', { email, password });
      const response = await api.post<LoginResponse>('/auth/login', { email, password });
      signIn(authFromLogin(response, clock.now()));
      navigate(safeRedirectPath(params.get('redirect')), { replace: true });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught : new ApiError(0, 'NETWORK', "Can't reach the server. Check your connection and try again."));
    } finally {
      setPending(false);
    }
  }

  const emailError = error?.code === 'EMAIL_TAKEN' ? error.message : messageForField(error?.fields, 'email');
  const passwordError = messageForField(error?.fields, 'password');
  const formError = emailError || passwordError ? undefined : error?.message;

  return (
    <Page>
      <PageHeader
        kicker="Account counter"
        title={
          <>
            {screen} <em className="italic">to book</em>
          </>
        }
        description={isRegister ? 'Create an account to book tickets.' : 'Use your account, or create one in a single step.'}
      />
      <section className="w-full max-w-[480px] rounded border border-line bg-surface p-xl" aria-label="Account access">
        <div role="tablist" aria-label="Authentication mode" className="grid grid-cols-2 gap-xs rounded border border-line bg-paper p-xs">
          <button
            type="button"
            role="tab"
            aria-selected={!isRegister}
            aria-controls="auth-form"
            onClick={() => selectMode('login')}
            className={`min-h-[44px] rounded px-md py-sm font-body text-label-md ${!isRegister ? 'border border-muted bg-surface text-ink' : 'text-muted'}`}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isRegister}
            aria-controls="auth-form"
            onClick={() => selectMode('register')}
            className={`min-h-[44px] rounded px-md py-sm font-body text-label-md ${isRegister ? 'border border-muted bg-surface text-ink' : 'text-muted'}`}
          >
            Create account
          </button>
        </div>
        <form id="auth-form" className="mt-xl flex flex-col gap-lg" noValidate onSubmit={submit}>
          {formError && <p role="alert" className="font-body text-body-md text-error">{formError}</p>}
          <label className="flex flex-col gap-xs" htmlFor="auth-email">
            <span className="font-body text-label-md text-ink">Email address</span>
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              disabled={pending}
              aria-invalid={emailError ? true : undefined}
              aria-describedby={emailError ? 'auth-email-error' : undefined}
              onChange={(event) => setEmail(event.target.value)}
              className="min-h-[44px] rounded border border-muted bg-paper px-md py-sm font-body text-body-lg text-ink"
            />
            {emailError && <span id="auth-email-error" role="alert" className="font-body text-body-md text-error">{emailError}</span>}
          </label>
          <div className="flex flex-col gap-xs">
            <label className="font-body text-label-md text-ink" htmlFor="auth-password">Password</label>
            <span id="auth-password-hint" className="font-body text-body-md text-muted">8 to 128 characters</span>
            <span className="flex gap-sm">
              <input
                id="auth-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                value={password}
                disabled={pending}
                aria-invalid={passwordError ? true : undefined}
                aria-describedby={passwordError ? 'auth-password-hint auth-password-error' : 'auth-password-hint'}
                onChange={(event) => setPassword(event.target.value)}
                className="min-h-[44px] min-w-0 flex-1 rounded border border-muted bg-paper px-md py-sm font-body text-body-lg text-ink"
              />
              <button
                type="button"
                aria-pressed={showPassword}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                disabled={pending}
                onClick={() => setShowPassword((visible) => !visible)}
                className="min-h-[44px] rounded border border-muted px-md py-sm font-body text-label-md text-ink"
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </span>
            {passwordError && <span id="auth-password-error" role="alert" className="font-body text-body-md text-error">{passwordError}</span>}
          </div>
          <button
            type="submit"
            disabled={pending}
            className="min-h-[44px] rounded border border-primary bg-primary px-base py-sm font-body text-label-md text-on-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending ? `${isRegister ? 'Creating account' : 'Signing in'}…` : screen}
          </button>
        </form>
      </section>
    </Page>
  );
}

export function EventsPage() {
  useDocumentTitle('Events');
  const clock = useClock();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState<EventFilters>(() => ({
    ...EMPTY_FILTERS,
    q: params.get('q') ?? '',
    category: params.get('category') ?? '',
    dateFrom: params.get('date_from') ?? '',
    dateTo: params.get('date_to') ?? '',
    priceMin: params.get('price_min') ?? '',
    priceMax: params.get('price_max') ?? '',
  }));
  const [items, setItems] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const rangeError = invalidRange(filters);
  const activeFilters = Object.keys(filtersToQuery(filters)).length > 0;

  const query = useMemo(() => filtersToQuery(filters), [filters]);

  useEffect(() => {
    const next = new URLSearchParams(query);
    if (params.toString() !== next.toString()) setParams(next, { replace: true });
  }, [params, query, setParams]);

  const load = useCallback(async () => {
    if (rangeError) return;
    setLoading(true);
    setError(null);
    try {
      const response = activeFilters
        ? await api.get<{ items: Event[] }>('/events/search', { query })
        : await api.get<{ items: Event[] }>('/events');
      setItems(response.items);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught : new ApiError(0, 'NETWORK', "Can't reach the server. Check your connection and try again."));
    } finally {
      setLoading(false);
    }
  }, [activeFilters, api, query, rangeError]);

  useEffect(() => {
    if (rangeError) return;
    const timer = window.setTimeout(() => void load(), activeFilters ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [activeFilters, load, rangeError]);

  function updateFilter<K extends keyof EventFilters>(key: K, value: EventFilters[K]) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  function setDateRange(days: number) {
    const start = localDay(clock.now());
    const end = new Date(clock.now());
    end.setDate(end.getDate() + days);
    setFilters((current) => ({ ...current, dateFrom: start, dateTo: localDay(end) }));
  }

  const groups = groupByDay(items);
  return (
    <Page>
      <PageHeader
        kicker="Programme"
        title={
          <>
            What&rsquo;s <em className="italic">on</em>
          </>
        }
        description={`All times shown in your local timezone (${formatTimezone(clock.now())}).`}
      />
      <section aria-label="Event filters" className="grid gap-base rounded border border-line bg-surface p-base md:grid-cols-3">
        <label className="flex flex-col gap-xs font-body text-label-md text-ink">
          Search events
          <input aria-label="Search events" type="search" value={filters.q} onChange={(event) => updateFilter('q', event.target.value)} className="min-h-[44px] rounded border border-muted bg-paper px-md text-body-lg" />
        </label>
        <label className="flex flex-col gap-xs font-body text-label-md text-ink">
          Category
          <select value={filters.category} onChange={(event) => updateFilter('category', event.target.value)} className="min-h-[44px] rounded border border-muted bg-paper px-md text-body-lg">
            <option value="">All categories</option>
            <option value="concert">Concert</option><option value="conference">Conference</option><option value="sports">Sports</option><option value="theatre">Theatre</option>
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-sm">
          <button type="button" onClick={() => setDateRange(0)} className="min-h-[44px] rounded border border-muted px-md font-body text-label-md">Today</button>
          <button type="button" onClick={() => setDateRange(6)} className="min-h-[44px] rounded border border-muted px-md font-body text-label-md">Next 7 days</button>
          <button type="button" onClick={() => setFilters(EMPTY_FILTERS)} className="min-h-[44px] rounded border border-muted px-md font-body text-label-md">Clear filters</button>
        </div>
        <label className="flex flex-col gap-xs font-body text-label-md text-ink">From date<input aria-label="From date" type="date" value={filters.dateFrom} onChange={(event) => updateFilter('dateFrom', event.target.value)} className="min-h-[44px] rounded border border-muted bg-paper px-md" /></label>
        <label className="flex flex-col gap-xs font-body text-label-md text-ink">To date<input aria-label="To date" type="date" value={filters.dateTo} onChange={(event) => updateFilter('dateTo', event.target.value)} className="min-h-[44px] rounded border border-muted bg-paper px-md" /></label>
        <label className="flex flex-col gap-xs font-body text-label-md text-ink">Minimum price<input aria-label="Minimum price" type="number" inputMode="decimal" value={filters.priceMin} onChange={(event) => updateFilter('priceMin', event.target.value)} className="min-h-[44px] rounded border border-muted bg-paper px-md" /></label>
        <label className="flex flex-col gap-xs font-body text-label-md text-ink">Maximum price<input aria-label="Maximum price" type="number" inputMode="decimal" value={filters.priceMax} onChange={(event) => updateFilter('priceMax', event.target.value)} className="min-h-[44px] rounded border border-muted bg-paper px-md" /></label>
      </section>
      {rangeError && <p role="alert" className="font-body text-body-md text-error">{rangeError}</p>}
      {loading && <div className="rounded border border-line bg-surface p-xl"><span className="sr-only">Loading events</span><div aria-hidden="true" className="h-[88px] rounded bg-paper" /></div>}
      {error && <div role="alert" className="rounded border border-error bg-error-surface p-base font-body text-body-md"><p>{error.message}</p><button type="button" onClick={() => void load()} className="mt-base min-h-[44px] rounded border border-muted px-md font-body text-label-md">Retry</button></div>}
      {!loading && !error && items.length === 0 && <p className="rounded border border-line bg-surface p-xl font-body text-body-lg">{activeFilters ? 'No events match your current filters.' : 'No upcoming events.'}</p>}
      {!loading && !error && items.length > 0 && <section aria-label="Upcoming events" className="flex flex-col gap-lg"><p className="font-mono text-mono-sm text-muted">{items.length} {activeFilters ? 'results' : 'upcoming'}</p>{groups.map(([day, events]) => <div key={day} className="rounded border border-line bg-surface"><h2 className="border-b border-line px-base py-sm font-headline text-heading-md text-ink">{day}</h2>{events.map((item) => <EventRow key={item.id} event={item} now={clock.now()} />)}</div>)}</section>}
    </Page>
  );
}

const categoryImages: Record<Category, string> = { concert: concertImage, conference: conferenceImage, sports: sportsImage, theatre: theatreImage };

function EventRow({ event, now }: { event: Event; now: Date }) {
  const started = hasStarted(event.starts_at, now);
  const soldOut = event.seats_available === 0;
  const disabled = started || soldOut;
  return <article className="flex flex-col gap-base border-b border-line p-base last:border-b-0 sm:flex-row sm:items-center">
    <img src={categoryImages[event.category]} alt={`${event.category} category`} width="160" height="120" loading="lazy" className="h-[66px] w-[88px] rounded object-cover" />
    <div className="min-w-0 flex-1"><p className="font-mono text-mono-sm uppercase text-muted">{event.category}</p><h3 className="font-headline text-heading-md text-ink">{event.name}</h3><p className="font-body text-body-md text-muted">{event.venue} · {formatDateTime(event.starts_at)}</p><p className="font-body text-body-md text-muted">{formatMoney(event.price, CURRENCY_CODE)}</p><p className="font-body text-body-md text-muted">{event.seats_available} seats left</p>{event.seats_available > 0 && event.seats_available <= 10 && <span className="inline-block rounded bg-marigold px-sm py-xs font-body text-body-md text-ink">Few seats left</span>}</div>
    <button type="button" disabled={disabled} className="min-h-[44px] rounded border border-primary bg-primary px-base font-body text-label-md text-on-primary disabled:cursor-not-allowed disabled:bg-paper disabled:text-muted">{started ? 'Started' : soldOut ? 'Sold out' : 'Book'}</button>
  </article>;
}

function groupByDay(items: Event[]): Array<[string, Event[]]> {
  const grouped = new Map<string, Event[]>();
  for (const item of items) {
    const day = formatDayHeading(item.starts_at);
    grouped.set(day, [...(grouped.get(day) ?? []), item]);
  }
  return [...grouped.entries()];
}

function invalidRange(filters: EventFilters): string | null {
  if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) return 'The end date must be on or after the start date.';
  const minimum = Number(filters.priceMin);
  const maximum = Number(filters.priceMax);
  if (filters.priceMin && filters.priceMax && Number.isFinite(minimum) && Number.isFinite(maximum) && minimum > maximum) return 'The maximum price must be at least the minimum price.';
  return null;
}

function localDay(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function MyBookingsPage() {
  useDocumentTitle('My bookings');
  const clock = useClock();
  return (
    <Page>
      <PageHeader
        title={
          <>
            Your <em className="italic">bookings</em>
          </>
        }
        description={`Upcoming and past reservations in your local timezone (${formatTimezone(clock.now())}).`}
      />
    </Page>
  );
}

export function AdminPage() {
  useDocumentTitle('Admin');
  return (
    <Page>
      <PageHeader
        kicker="Programme management"
        title={
          <>
            Events <em className="italic">programme</em>
          </>
        }
      />
    </Page>
  );
}

export function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <Page>
      <PageHeader
        title={
          <>
            Page <em className="italic">not found</em>
          </>
        }
        description="That address doesn't match anything here."
      />
      <Link
        to="/events"
        className="bg-surface text-ink border-muted hover:bg-paper inline-flex min-h-[44px] w-fit items-center justify-center rounded border px-base py-sm font-body text-label-md"
      >
        Back to events
      </Link>
    </Page>
  );
}
