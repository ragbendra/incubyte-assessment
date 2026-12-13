import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../lib/api';
import { useApi } from '../lib/api-context';
import { useAuth } from '../lib/auth';
import { categoryColours, categoryDescriptions, categoryImages } from '../lib/categories';
import { CURRENCY_CODE } from '../lib/config';
import { formatDateTime, formatMoney, formatReference, toMinorUnits, totalPrice } from '../lib/format';
import type { Booking, Event } from '../lib/types';
import { Dialog } from '../components/Dialog';
import { ArrowRightIcon, CopyIcon, MinusIcon, PlusIcon } from '../components/icons';

const UNCERTAIN = "We couldn't confirm your booking. Check My bookings before trying again.";

const tickets = (count: number) => `${count} ${count === 1 ? 'ticket' : 'tickets'}`;
const clamp = (value: number, seats: number) => Math.max(1, Math.min(value, seats));

interface BookingDrawerProps {
  /** A snapshot taken when the drawer opened. A list refetch never changes what the person is booking. */
  event: Event;
  onClose: () => void;
  /** Seats changed or the event went away on the server, so the list behind the drawer should refresh. */
  onChanged: () => void;
}

export function BookingDrawer({ event, onClose, onChanged }: BookingDrawerProps) {
  const api = useApi();
  const { auth } = useAuth();
  const successRef = useRef<HTMLHeadingElement>(null);
  const inFlight = useRef(false);
  const [seats, setSeats] = useState(event.seats_available);
  const [text, setText] = useState('1');
  const [pending, setPending] = useState(false);
  const [booked, setBooked] = useState<Booking | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false); // the event started or is gone: nothing left to book
  const [copied, setCopied] = useState(false);

  // The Book button disappears on success, so move focus to the confirmation.
  useEffect(() => {
    if (booked) successRef.current?.focus();
  }, [booked]);

  const count = text === '' ? 0 : Number(text);
  const valid = count >= 1 && count <= seats;
  const locked = pending;
  const free = toMinorUnits(event.price) === 0;

  function onType(raw: string) {
    const digits = raw.replace(/\D/g, '');
    setText(digits === '' ? '' : String(clamp(Number(digits), seats)));
  }

  function step(delta: number) {
    setText(String(clamp(count + delta, seats)));
  }

  async function book() {
    if (inFlight.current || !valid || finished) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      setBooked(await api.post<Booking>(`/events/${event.id}/book`, { tickets: count }));
      onChanged();
    } catch (caught) {
      if (!(caught instanceof ApiError) || caught.code === 'NETWORK' || caught.code === 'TIMEOUT') {
        setError(UNCERTAIN);
      } else if (caught.code === 'INSUFFICIENT_SEATS') {
        const left = Number(caught.details?.seats_available);
        if (Number.isInteger(left) && left >= 0) {
          setSeats(left);
          setText((current) => String(clamp(Number(current) || 1, left)));
        }
        setError(caught.message);
        onChanged();
      } else if (caught.code === 'EVENT_STARTED' || caught.code === 'NOT_FOUND') {
        setFinished(true);
        setError(caught.message);
        onChanged();
      } else {
        setError(caught.message);
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  async function copyReference(reference: string) {
    try {
      await navigator.clipboard.writeText(reference);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const stepButton =
    'bg-surface text-ink border-muted hover:bg-paper inline-flex h-[44px] w-[44px] items-center justify-center rounded border disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled-bg disabled:text-disabled-text';

  return (
    <Dialog open onClose={onClose} title="Book tickets" variant="drawer" locked={locked}>
      {booked ? (
        <div className="flex flex-col gap-lg">
          <div className="flex flex-col gap-xs">
            <h3 ref={successRef} tabIndex={-1} className="font-headline text-headline-lg text-ink focus:outline-none">
              You&apos;re booked
            </h3>
            <p className="font-body text-body-md text-muted">Keep your reference. This booking is saved to your account.</p>
          </div>
          <div className="flex flex-col gap-md rounded border border-line bg-paper p-lg">
            <div className="flex items-center justify-between gap-sm">
              <span className="inline-flex items-center gap-xs rounded border border-line bg-surface px-sm py-xs font-mono text-mono-sm uppercase text-open">
                <span aria-hidden="true" className="h-sm w-sm rounded-full bg-open" />
                Confirmed
              </span>
              <span className="font-mono text-mono-sm uppercase tabular-nums text-muted">{tickets(booked.tickets)}</span>
            </div>
            <div className="flex flex-col gap-xs">
              <h3 className="font-headline text-title-md text-ink">{booked.event.name}</h3>
              <p className="font-body text-body-md tabular-nums text-muted">
                {formatDateTime(booked.event.starts_at)} · {booked.event.venue}
              </p>
            </div>
            <div className="flex items-center justify-between border-t border-dashed border-line pt-md">
              <span className="font-body text-body-md text-muted">Total</span>
              <span className="font-headline text-title-md tabular-nums text-ink">{formatMoney(booked.total_price, CURRENCY_CODE)}</span>
            </div>
            <div className="flex items-center justify-between gap-sm rounded border border-line bg-surface py-xs pr-xs pl-md">
              <span className="font-mono text-mono-md uppercase tracking-wider tabular-nums text-ink">{formatReference(booked.id)}</span>
              <button
                type="button"
                aria-label={`Copy booking reference ${formatReference(booked.id)}`}
                onClick={() => void copyReference(formatReference(booked.id))}
                className="inline-flex h-[44px] w-[44px] items-center justify-center rounded text-muted hover:text-ink"
              >
                <CopyIcon size={18} />
              </button>
            </div>
            <p role="status" className="font-body text-body-md text-muted">
              {copied ? 'Reference copied.' : ''}
            </p>
          </div>
          <Link
            to="/my-bookings"
            className="bg-surface text-ink border-muted hover:bg-paper inline-flex min-h-[44px] w-full items-center justify-center rounded border px-base py-sm font-body text-label-md"
          >
            View my bookings
          </Link>
          <button type="button" onClick={onClose} className="min-h-[44px] w-full rounded border border-primary bg-primary px-base py-sm font-body text-label-md text-on-primary">
            Done
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-lg">
          <div className="flex items-center gap-base">
            <img src={categoryImages[event.category]} alt="" width="88" height="66" className="h-[66px] w-[88px] shrink-0 rounded border border-line object-cover" />
            <div className="flex min-w-0 flex-col gap-xs">
              <span className="inline-flex items-center gap-sm font-mono text-mono-sm uppercase tracking-wider text-muted">
                <span aria-hidden="true" className={`h-sm w-sm rounded-sm ${categoryColours[event.category]}`} />
                {event.category}
              </span>
              <h3 className="font-headline text-headline-lg text-ink">{event.name}</h3>
            </div>
          </div>

          <dl className="grid grid-cols-[auto_1fr] gap-x-base gap-y-sm font-body text-body-md">
            <dt className="text-muted">When</dt>
            <dd className="tabular-nums text-ink">{formatDateTime(event.starts_at)}</dd>
            <dt className="text-muted">Where</dt>
            <dd className="text-ink">{event.venue}</dd>
            <dt className="text-muted">Event code</dt>
            <dd className="font-mono text-mono-md text-ink">{event.code}</dd>
            <dt className="text-muted">Booking for</dt>
            <dd className="break-all text-ink">{auth?.user.full_name || auth?.user.email}</dd>
          </dl>

          <section className="flex flex-col gap-xs border-t border-dashed border-line pt-lg">
            <h4 className="font-body text-label-md text-ink">About this event</h4>
            <p className="font-body text-body-md text-muted">{categoryDescriptions[event.category]}</p>
          </section>

          <div className="flex items-center justify-between gap-base border-t border-dashed border-line pt-lg">
            <div className="flex flex-col gap-xs">
              <label htmlFor="booking-quantity" className="font-body text-label-md text-ink">
                Quantity
              </label>
              <span className="inline-flex w-fit items-center rounded bg-marigold px-sm py-xs font-mono text-mono-sm uppercase tabular-nums text-on-marigold">
                {seats} {seats === 1 ? 'seat' : 'seats'} left
              </span>
            </div>
            <div className="inline-flex items-center gap-sm">
              <button type="button" aria-label="Decrease tickets" disabled={locked || count <= 1} onClick={() => step(-1)} className={stepButton}>
                <MinusIcon size={18} />
              </button>
              <input
                id="booking-quantity"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={text}
                disabled={locked || finished}
                onChange={(changed) => onType(changed.target.value)}
                onBlur={() => {
                  if (text === '') setText('1');
                }}
                className="min-h-[44px] w-[64px] rounded border border-muted bg-paper text-center font-body text-body-lg tabular-nums text-ink"
              />
              <button type="button" aria-label="Increase tickets" disabled={locked || finished || count >= seats} onClick={() => step(1)} className={stepButton}>
                <PlusIcon size={18} />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between rounded border border-line bg-paper p-base">
            <span className="font-body text-body-md tabular-nums text-muted">
              {valid ? (free ? tickets(count) : `${formatMoney(event.price, CURRENCY_CODE)} × ${tickets(count)}`) : '—'}
            </span>
            <span className="font-headline text-title-md tabular-nums text-ink">{valid ? formatMoney(totalPrice(event.price, count), CURRENCY_CODE) : '—'}</span>
          </div>

          <p className="font-body text-body-md text-muted">You can cancel until the event starts.</p>

          {error && (
            <p role="alert" className="rounded border border-error bg-error-surface p-base font-body text-body-md text-on-error-surface">
              {error}
            </p>
          )}

          <button
            type="button"
            disabled={pending || !valid || finished}
            onClick={() => void book()}
            className="inline-flex min-h-[44px] w-full items-center justify-between gap-sm rounded border border-indigo bg-indigo py-sm pr-sm pl-base font-body text-label-md text-on-primary disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled-bg disabled:text-disabled-text"
          >
            <span>{pending ? 'Booking…' : valid ? `Book ${tickets(count)}` : 'Book tickets'}</span>
            <span aria-hidden="true" className="inline-flex h-[28px] w-[28px] items-center justify-center rounded bg-marigold text-on-marigold">
              <ArrowRightIcon size={16} />
            </span>
          </button>
        </div>
      )}
    </Dialog>
  );
}
