import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useSearchParams } from 'react-router';
import { Dialog } from '../components/Dialog';
import { ArrowRightIcon, SlidersIcon } from '../components/icons';
import { ApiError } from '../lib/api';
import { useApi } from '../lib/api-context';
import { categoryColours, categoryImages } from '../lib/categories';
import { useClock } from '../lib/clock';
import { CURRENCY_CODE } from '../lib/config';
import { useDocumentTitle } from '../lib/document-title';
import { hasStarted } from '../lib/events';
import { EMPTY_FILTERS, filtersToQuery, type EventFilters } from '../lib/filters';
import { formatDayHeading, formatMoney, formatTime, formatTimezone } from '../lib/format';
import type { Event } from '../lib/types';
import { BookingDrawer } from './BookingDrawer';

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
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [bookingFor, setBookingFor] = useState<Event | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const latestRequest = useRef(0);
  const [, setTick] = useState(0);
  const rangeError = invalidRange(filters);
  const activeFilters = Object.keys(filtersToQuery(filters)).length > 0;

  const query = useMemo(() => filtersToQuery(filters), [filters]);

  useEffect(() => {
    const next = new URLSearchParams(query);
    if (params.toString() !== next.toString()) setParams(next, { replace: true });
  }, [params, query, setParams]);

  // `silent` refreshes the list in place (no skeleton, no error banner) so the open drawer and focus survive.
  const load = useCallback(async (options: { silent?: boolean } = {}) => {
    if (rangeError) {
      setLoading(false);
      return;
    }
    // Only the newest request may change the screen, so a slow older search cannot overwrite it.
    const request = ++latestRequest.current;
    if (!options.silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const response = activeFilters
        ? await api.get<{ items: Event[] }>('/events/search', { query })
        : await api.get<{ items: Event[] }>('/events');
      if (request === latestRequest.current) setItems(response.items);
    } catch (caught) {
      if (!options.silent && request === latestRequest.current) {
        setError(caught instanceof ApiError ? caught : new ApiError(0, 'NETWORK', "Can't reach the server. Check your connection and try again."));
      }
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [activeFilters, api, query, rangeError]);

  useEffect(() => {
    if (rangeError) return;
    const timer = window.setTimeout(() => void load(), activeFilters ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [activeFilters, load, rangeError]);

  // Re-render every 30 seconds so Book turns into Started without a refresh.
  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);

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
  const controls = <FilterControls filters={filters} update={updateFilter} clear={() => setFilters(EMPTY_FILTERS)} today={() => setDateRange(0)} nextWeek={() => setDateRange(6)} searchRef={searchRef} />;
  const count = `${items.length} ${activeFilters ? (items.length === 1 ? 'result' : 'results') : 'upcoming'}`;

  return (
    <>
      <section className="masthead-grid border-b border-line">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-xs px-base py-xl sm:px-xl">
          <h1 tabIndex={-1} className="font-headline text-display-lg-mobile text-ink focus:outline-none md:font-serif-display md:text-display-lg">
            What&apos;s on, <em className="italic">soon</em>
          </h1>
          <p className="font-body text-body-lg text-muted">All times shown in your local timezone ({formatTimezone(clock.now())}).</p>
        </div>
      </section>
      <div className="mx-auto w-full max-w-[1200px] flex-1 px-base py-xl sm:px-xl">
        <div className="lg:grid lg:grid-cols-[280px_1fr] lg:gap-2xl">
          <aside aria-label="Filter events" className="sticky top-xl hidden self-start rounded border border-line bg-surface p-base lg:flex lg:flex-col lg:gap-lg">
            {controls}
          </aside>
          <div className="flex min-w-0 flex-col gap-lg">
            <div className="flex items-center justify-between gap-base">
              <p role="status" className="font-mono text-mono-md uppercase tracking-wider text-muted">{loading && items.length === 0 ? '' : count}</p>
              <button type="button" onClick={() => setFiltersOpen(true)} className="inline-flex min-h-[44px] items-center gap-sm rounded border border-muted bg-surface px-base font-body text-label-md lg:hidden">
                <SlidersIcon size={18} />
                Filters
              </button>
            </div>
            {rangeError && <p role="alert" className="font-body text-body-md text-error">{rangeError}</p>}
            {loading && items.length === 0 && (
              <div className="flex flex-col gap-base">
                <span className="sr-only">Loading events</span>
                {[1, 2, 3].map((row) => <div key={row} aria-hidden="true" className="h-[98px] rounded border border-line bg-surface" />)}
              </div>
            )}
            {error && (
              <div role="alert" className="rounded border border-error bg-error-surface p-base font-body text-body-md">
                <p>{error.message}</p>
                <button type="button" onClick={() => void load()} className="mt-base min-h-[44px] rounded border border-muted px-md font-body text-label-md">Retry</button>
              </div>
            )}
            {!loading && !error && items.length === 0 && (
              <section className="flex flex-col items-center gap-md rounded border border-line bg-surface p-2xl text-center">
                <p className="font-body text-body-lg text-ink">{activeFilters ? 'No events match your current filters.' : 'No upcoming events.'}</p>
                {activeFilters && <button type="button" onClick={() => setFilters(EMPTY_FILTERS)} className="min-h-[44px] rounded border border-muted px-base font-body text-label-md">Clear filters</button>}
              </section>
            )}
            {!error && items.length > 0 && (
              <section aria-label="Events programme" aria-busy={loading} className="flex flex-col gap-xl">
                {groups.map(([day, events]) => (
                  <div key={day}>
                    <h2 className="sticky top-0 z-10 border-b border-line bg-paper py-sm font-mono text-mono-md uppercase tracking-wider text-ink">{day}</h2>
                    <div className="overflow-hidden rounded-b border-x border-b border-line bg-surface">
                      {events.map((item) => <EventRow key={item.id} event={item} now={clock.now()} onBook={() => setBookingFor(item)} />)}
                    </div>
                  </div>
                ))}
              </section>
            )}
          </div>
        </div>
      </div>
      {bookingFor && <BookingDrawer event={bookingFor} onClose={() => setBookingFor(null)} onChanged={() => void load({ silent: true })} />}
      <Dialog open={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filter events" variant="drawer">
        {filtersOpen && (
          <div className="flex flex-col gap-lg">
            {controls}
            <button type="button" onClick={() => setFiltersOpen(false)} className="min-h-[44px] rounded border border-primary bg-primary px-base font-body text-label-md text-on-primary">Show events</button>
          </div>
        )}
      </Dialog>
    </>
  );
}

function FilterControls({ filters, update, clear, today, nextWeek, searchRef }: { filters: EventFilters; update: <K extends keyof EventFilters>(key: K, value: EventFilters[K]) => void; clear: () => void; today: () => void; nextWeek: () => void; searchRef: RefObject<HTMLInputElement | null> }) {
  return <>
    <label className="flex flex-col gap-xs font-body text-label-md text-ink">Search<div className="relative"><span aria-hidden="true" className="absolute top-1/2 left-md -translate-y-1/2 text-muted">⌕</span><input ref={searchRef} aria-label="Search events" type="search" placeholder="Title or venue" value={filters.q} onChange={(event) => update('q', event.target.value)} className="min-h-[44px] w-full rounded border border-muted bg-paper py-sm pr-md pl-2xl text-body-lg" /></div></label>
    <div className="flex flex-col gap-xs"><span className="font-body text-label-md text-ink">Category</span>{(['concert', 'conference', 'sports', 'theatre'] as const).map((category) => <button key={category} type="button" aria-pressed={filters.category === category} onClick={() => update('category', filters.category === category ? '' : category)} className={`inline-flex min-h-[44px] items-center gap-sm rounded border px-md font-body text-label-md capitalize ${filters.category === category ? 'border-indigo bg-marigold text-on-marigold' : 'border-muted bg-surface text-ink'}`}><span className={`h-sm w-sm rounded-sm ${categoryColours[category]}`} />{category}</button>)}</div>
    <div className="grid grid-cols-2 gap-sm"><button type="button" onClick={today} className="min-h-[44px] rounded border border-muted bg-surface px-sm font-body text-label-md">Today</button><button type="button" onClick={nextWeek} className="min-h-[44px] rounded border border-muted bg-surface px-sm font-body text-label-md">Next 7 days</button></div>
    <label className="flex flex-col gap-xs font-body text-label-md text-ink">From date<input aria-label="From date" type="date" value={filters.dateFrom} onChange={(event) => update('dateFrom', event.target.value)} className="min-h-[44px] rounded border border-muted bg-paper px-md" /></label>
    <label className="flex flex-col gap-xs font-body text-label-md text-ink">To date<input aria-label="To date" type="date" value={filters.dateTo} onChange={(event) => update('dateTo', event.target.value)} className="min-h-[44px] rounded border border-muted bg-paper px-md" /></label>
    <div className="grid grid-cols-2 gap-sm"><label className="flex flex-col gap-xs font-body text-label-md text-ink">Minimum price<input aria-label="Minimum price" type="number" min="0" inputMode="decimal" value={filters.priceMin} onChange={(event) => update('priceMin', event.target.value)} className="min-h-[44px] rounded border border-muted bg-paper px-md" /></label><label className="flex flex-col gap-xs font-body text-label-md text-ink">Maximum price<input aria-label="Maximum price" type="number" min="0" inputMode="decimal" value={filters.priceMax} onChange={(event) => update('priceMax', event.target.value)} className="min-h-[44px] rounded border border-muted bg-paper px-md" /></label></div>
    <button type="button" onClick={clear} className="min-h-[44px] rounded border border-muted bg-surface px-md font-body text-label-md text-ink">Clear filters</button>
  </>;
}

function EventRow({ event, now, onBook }: { event: Event; now: Date; onBook: () => void }) {
  const started = hasStarted(event.starts_at, now);
  const soldOut = event.seats_available === 0;
  const disabled = started || soldOut;
  const status = started ? 'Started' : soldOut ? 'Sold out' : event.seats_available <= 10 ? 'Filling fast' : null;
  const statusColour = started ? 'border border-muted bg-paper text-started' : soldOut ? 'bg-sold-out text-on-error' : 'bg-marigold text-on-marigold';
  const parts = new Intl.DateTimeFormat('en-US', { weekday: 'short', day: '2-digit', month: 'short' }).formatToParts(new Date(event.starts_at));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return <article className="flex flex-col justify-between gap-base border-b border-line p-base last:border-b-0 md:flex-row md:items-center hover:bg-paper/40">
    <div className="flex min-w-0 items-start gap-base md:items-center"><div aria-hidden="true" className="flex w-[56px] shrink-0 flex-col items-center rounded bg-marigold px-xs py-sm text-on-marigold"><span className="font-mono text-mono-sm uppercase leading-none">{part('weekday')}</span><span className="font-headline text-title-md leading-tight">{part('day')}</span><span className="font-mono text-mono-sm uppercase leading-none">{part('month')}</span></div><img src={categoryImages[event.category]} alt={`${event.category} category`} width="160" height="120" loading="lazy" className="h-[48px] w-[64px] shrink-0 rounded border border-line object-cover sm:h-[66px] sm:w-[88px]" /><div className="flex min-w-0 flex-col gap-xs"><div className="flex flex-wrap items-center gap-sm"><time className="font-mono text-mono-sm uppercase text-muted">{formatTime(event.starts_at)}</time>{status && <span className={`inline-flex items-center gap-xs rounded px-sm py-xs font-mono text-mono-sm uppercase ${statusColour}`}><span className={`h-sm w-sm rounded-full ${status === 'Filling fast' ? 'bg-ink' : status === 'Sold out' ? 'bg-on-error' : 'bg-started'}`} />{status}</span>}</div><h3 className="font-headline text-title-md leading-snug text-ink">{event.name}</h3><div className="flex flex-wrap items-center gap-md text-body-md text-muted"><span>{event.venue}</span><span className="inline-flex items-center gap-xs font-mono text-mono-sm uppercase text-ink"><span className={`h-sm w-sm rounded-sm ${categoryColours[event.category]}`} />{event.category}</span></div></div></div>
    <div className="flex shrink-0 items-center justify-between gap-lg pl-[72px] md:justify-end md:pl-0"><div className="flex flex-col gap-xs md:items-end"><span className="font-body text-label-md tabular-nums text-ink">{formatMoney(event.price, CURRENCY_CODE)}</span><span className="font-body text-body-md tabular-nums text-muted">{event.seats_available} {event.seats_available === 1 ? 'seat' : 'seats'} left</span>{status === 'Filling fast' && <span className="sr-only">Few seats left</span>}</div><button type="button" disabled={disabled} onClick={onBook} className="inline-flex min-h-[44px] items-center justify-center gap-sm rounded border border-primary bg-primary py-sm pr-sm pl-base font-body text-label-md text-on-primary disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled-bg disabled:text-disabled-text"><span>{disabled ? status : 'Book'}</span>{!disabled && <span className="inline-flex h-[24px] w-[24px] items-center justify-center rounded bg-marigold text-on-marigold"><ArrowRightIcon size={16} /></span>}</button></div>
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
