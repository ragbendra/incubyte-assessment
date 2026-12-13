import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Dialog } from '../components/Dialog';
import { CopyIcon } from '../components/icons';
import { ApiError } from '../lib/api';
import { useApi } from '../lib/api-context';
import { useClock } from '../lib/clock';
import { CURRENCY_CODE } from '../lib/config';
import { useDocumentTitle } from '../lib/document-title';
import { hasStarted } from '../lib/events';
import { formatDateTime, formatMoney, formatReference, formatTimezone } from '../lib/format';
import type { Booking } from '../lib/types';
import { PageHeader } from './PageHeader';
import { Page } from './pages';

const NETWORK_MESSAGE = "Can't reach the server. Check your connection and try again.";
/** The server says this booking can no longer be cancelled, or is not there. The list behind is out of date. */
const STALE_CODES = new Set(['ALREADY_CANCELLED', 'EVENT_STARTED', 'NOT_FOUND']);

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** A booking can be cancelled while it is confirmed and its event has not started. */
function isCancellable(booking: Booking, now: Date): boolean {
  return booking.status === 'confirmed' && !hasStarted(booking.event.starts_at, now);
}

const startTime = (booking: Booking) => Date.parse(booking.event.starts_at);

/** Upcoming: soonest event first. Past (completed or cancelled): most recent event first. */
function splitBookings(items: Booking[], now: Date) {
  const upcoming = items.filter((item) => isCancellable(item, now)).sort((a, b) => startTime(a) - startTime(b) || a.id - b.id);
  const past = items.filter((item) => !isCancellable(item, now)).sort((a, b) => startTime(b) - startTime(a) || b.id - a.id);
  return { upcoming, past };
}

export function MyBookingsPage() {
  useDocumentTitle('My bookings');
  const api = useApi();
  const clock = useClock();
  const [items, setItems] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [cancelling, setCancelling] = useState<Booking | null>(null);
  const [notice, setNotice] = useState(''); // announced politely until the next action
  const [problem, setProblem] = useState(''); // announced as an alert until the next action
  const [cancelCount, setCancelCount] = useState(0);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const latestRequest = useRef(0);
  const [, setTick] = useState(0);

  // `silent` refreshes the list in place, with no error banner if it fails. Only the newest request may change the screen.
  const fetchList = useCallback(
    async (silent: boolean) => {
      const request = ++latestRequest.current;
      try {
        const response = await api.get<{ items: Booking[] }>('/bookings/me');
        if (request === latestRequest.current) setItems(response.items);
      } catch (caught) {
        if (!silent && request === latestRequest.current) {
          setLoadError(caught instanceof ApiError ? caught : new ApiError(0, 'NETWORK', NETWORK_MESSAGE));
        }
      } finally {
        if (request === latestRequest.current) setLoading(false);
      }
    },
    [api],
  );

  // Load when the page opens. Starting from a timer keeps the effect free of synchronous state updates.
  useEffect(() => {
    const timer = window.setTimeout(() => void fetchList(false), 0);
    return () => window.clearTimeout(timer);
  }, [fetchList]);

  function retry() {
    setLoading(true);
    setLoadError(null);
    void fetchList(false);
  }

  // Re-render every 30 seconds so a booking stops being cancellable the moment its event starts.
  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // The Cancel button disappears with the booking, so move focus to the confirmation once the dialog is gone.
  useEffect(() => {
    if (cancelCount > 0) noticeRef.current?.focus();
  }, [cancelCount]);

  function startCancel(booking: Booking) {
    setNotice('');
    setProblem('');
    setCancelling(booking);
  }

  function onCancelled(updated: Booking) {
    setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    setCancelling(null);
    setNotice(`Booking cancelled. ${plural(updated.tickets, 'seat')} returned.`);
    setCancelCount((count) => count + 1);
  }

  function onStale(message: string) {
    setCancelling(null);
    setProblem(message);
    void fetchList(true);
  }

  async function copyReference(reference: string) {
    try {
      await navigator.clipboard.writeText(reference);
      setProblem('');
      setNotice(`Reference ${reference} copied.`);
    } catch {
      setNotice('');
      setProblem("Couldn't copy the reference. Select it and copy it by hand.");
    }
  }

  const now = clock.now();
  const { upcoming, past } = splitBookings(items, now);

  return (
    <Page>
      <PageHeader
        title={
          <>
            Your <em className="italic">bookings</em>
          </>
        }
        description={`Upcoming and past reservations in your local timezone (${formatTimezone(now)}).`}
      />
      <p ref={noticeRef} role="status" tabIndex={-1} className="font-body text-body-md text-ink empty:hidden focus:outline-none">
        {notice}
      </p>
      {problem && (
        <p role="alert" className="rounded border border-error bg-error-surface p-base font-body text-body-md text-on-error-surface">
          {problem}
        </p>
      )}

      {loading && items.length === 0 && (
        <div className="flex flex-col gap-base">
          <span className="sr-only">Loading bookings</span>
          {[1, 2, 3].map((row) => (
            <div key={row} aria-hidden="true" className="h-[72px] rounded border border-line bg-surface" />
          ))}
        </div>
      )}

      {loadError && (
        <div role="alert" className="rounded border border-error bg-error-surface p-base font-body text-body-md text-on-error-surface">
          <p>{loadError.message}</p>
          <button
            type="button"
            onClick={retry}
            className="mt-base min-h-[44px] rounded border border-muted bg-surface px-md font-body text-label-md text-ink hover:bg-paper"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !loadError && items.length === 0 && (
        <section className="flex flex-col items-center gap-md rounded border border-line bg-surface p-2xl text-center">
          <p className="font-body text-body-lg text-ink">You have no bookings yet.</p>
          <Link
            to="/events"
            className="inline-flex min-h-[44px] items-center justify-center rounded border border-primary bg-primary px-base font-body text-label-md text-on-primary"
          >
            Browse events
          </Link>
        </section>
      )}

      {items.length > 0 && (
        <>
          <Section id="heading-upcoming" index="01" title="Upcoming">
            {upcoming.length === 0 ? (
              <p className="p-base font-body text-body-md text-muted">No upcoming bookings.</p>
            ) : (
              upcoming.map((booking, position) => (
                <BookingRow
                  key={booking.id}
                  booking={booking}
                  number={position + 1}
                  cancellable
                  onCancel={() => startCancel(booking)}
                  onCopy={() => void copyReference(formatReference(booking.id))}
                />
              ))
            )}
          </Section>
          {past.length > 0 && (
            <Section id="heading-past" index="02" title="Past">
              {past.map((booking, position) => (
                <BookingRow key={booking.id} booking={booking} number={upcoming.length + position + 1} />
              ))}
            </Section>
          )}
        </>
      )}

      {cancelling && <CancelDialog booking={cancelling} onClose={() => setCancelling(null)} onCancelled={onCancelled} onStale={onStale} />}
    </Page>
  );
}

function Section({ id, index, title, children }: { id: string; index: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-md">
      <h2 id={id} className="border-b border-line pb-sm font-mono text-mono-md tracking-wider text-ink uppercase">
        <span aria-hidden="true">{index} — </span>
        {title}
      </h2>
      <div className="divide-y divide-line rounded border border-line bg-surface">{children}</div>
    </section>
  );
}

interface BookingRowProps {
  booking: Booking;
  number: number;
  /** Set on upcoming rows only: they get the Cancel button, the cancel-until line and the copy button. */
  cancellable?: boolean;
  onCancel?: () => void;
  onCopy?: () => void;
}

function BookingRow({ booking, number, cancellable = false, onCancel, onCopy }: BookingRowProps) {
  const reference = formatReference(booking.id);
  const startsAt = formatDateTime(booking.event.starts_at);
  const state = booking.status === 'cancelled' ? 'Cancelled' : cancellable ? 'Confirmed' : 'Completed';
  const tone = state === 'Confirmed' ? 'text-open' : 'text-started';
  const dot = state === 'Confirmed' ? 'bg-open' : 'bg-started';
  return (
    <article className="flex flex-col justify-between gap-base p-base md:flex-row md:items-center">
      <div className="flex min-w-0 items-start gap-md md:items-center">
        <span className="shrink-0 pt-xs font-mono text-mono-sm text-muted tabular-nums md:pt-0" aria-hidden="true">
          #{String(number).padStart(2, '0')}
        </span>
        <div className="flex min-w-0 flex-col gap-xs">
          <h3 className="font-headline text-title-md leading-snug text-ink">{booking.event.name}</h3>
          <p className="font-body text-body-md text-muted tabular-nums">{`${startsAt} · ${booking.event.venue}`}</p>
          {cancellable && <p className="font-body text-body-md text-muted tabular-nums">{`Cancel until ${startsAt}`}</p>}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-md pl-[36px] md:justify-end md:pl-0">
        {cancellable ? (
          <span className="inline-flex items-center gap-xs rounded border border-line bg-paper py-xs pr-xs pl-sm">
            <span className="font-mono text-mono-sm text-ink uppercase tabular-nums">{reference}</span>
            <button
              type="button"
              aria-label={`Copy booking reference ${reference}`}
              onClick={onCopy}
              className="inline-flex h-[44px] w-[44px] items-center justify-center rounded text-muted hover:text-ink"
            >
              <CopyIcon size={14} />
            </button>
          </span>
        ) : (
          <span className="font-mono text-mono-sm text-muted uppercase tabular-nums">{reference}</span>
        )}
        <span className={`font-body text-body-md tabular-nums ${cancellable ? 'text-ink' : 'text-muted'}`}>{plural(booking.tickets, 'ticket')}</span>
        <span className={`font-body text-label-md tabular-nums ${cancellable ? 'text-ink' : 'text-muted'}`}>
          {formatMoney(booking.total_price, CURRENCY_CODE)}
        </span>
        <span className="inline-flex shrink-0 items-center gap-xs rounded border border-line bg-paper px-sm py-xs">
          <span className={`h-sm w-sm shrink-0 rounded-full ${dot}`} aria-hidden="true" />
          <span className={`font-mono text-mono-sm uppercase ${tone} ${state === 'Cancelled' ? 'line-through' : ''}`}>{state}</span>
        </span>
        {cancellable && (
          <button
            type="button"
            aria-label={`Cancel booking ${reference}`}
            onClick={onCancel}
            className="inline-flex min-h-[44px] items-center justify-center rounded border border-error bg-surface px-md py-xs font-body text-label-md text-error transition-transform duration-button-press hover:bg-error-surface active:scale-[0.98] motion-reduce:transition-none"
          >
            Cancel booking
          </button>
        )}
      </div>
    </article>
  );
}

interface CancelDialogProps {
  booking: Booking;
  onClose: () => void;
  onCancelled: (updated: Booking) => void;
  /** The server says the booking is already cancelled, started, or gone. */
  onStale: (message: string) => void;
}

function CancelDialog({ booking, onClose, onCancelled, onStale }: CancelDialogProps) {
  const api = useApi();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      onCancelled(await api.post<Booking>(`/bookings/${booking.id}/cancel`));
    } catch (caught) {
      if (caught instanceof ApiError && STALE_CODES.has(caught.code)) {
        onStale(caught.message);
      } else {
        // A network failure or server error: stay open so the person can try again.
        setError(caught instanceof ApiError ? caught.message : NETWORK_MESSAGE);
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title="Cancel booking?" locked={pending}>
      <div className="flex flex-col gap-base">
        <p className="font-body text-body-lg text-muted">
          {`Cancel ${plural(booking.tickets, 'ticket')} for ${booking.event.name}? The seats go back on sale immediately.`}
        </p>
        {error && (
          <p role="alert" className="rounded border border-error bg-error-surface p-base font-body text-body-md text-on-error-surface">
            {error}
          </p>
        )}
        <div className="flex items-center justify-end gap-sm pt-sm">
          <button
            type="button"
            disabled={pending}
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center rounded border border-muted bg-surface px-base py-sm font-body text-label-md text-ink hover:bg-paper disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled-bg disabled:text-disabled-text"
          >
            Keep booking
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => void confirm()}
            className="inline-flex min-h-[44px] items-center justify-center rounded border border-error bg-error px-base py-sm font-body text-label-md text-on-error disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled-bg disabled:text-disabled-text"
          >
            {pending ? 'Cancelling…' : 'Cancel booking'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
