import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import type { Clock } from '../lib/clock';
import { fixedClock } from '../lib/clock';
import { formatDateTime } from '../lib/format';
import { server } from '../test/server';
import { renderApp, userAuth } from '../test/render';

const API = 'http://localhost/api';
const NOW = '2030-06-01T10:00:00Z';
const STARTS_AT = '2030-06-02T14:00:00Z';
const PAST_STARTS_AT = '2030-05-20T19:30:00Z';
const authAtTestTime = { ...userAuth, expiresAt: Date.parse('2031-01-01T00:00:00Z') };
const NETWORK_MESSAGE = "Can't reach the server. Check your connection and try again.";

function booking(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    event: { id: 1, name: 'Late night jazz', venue: 'Town Hall', starts_at: STARTS_AT },
    tickets: 2,
    total_price: '68.00',
    booked_at: '2030-05-30T08:00:00Z',
    status: 'confirmed',
    ...overrides,
  };
}

const cancelled = (overrides: Record<string, unknown> = {}) => booking({ status: 'cancelled', ...overrides });

/** Serves GET /bookings/me. Each call returns the next list; the last list repeats. Returns the call counter. */
function serveBookings(...lists: Array<Array<Record<string, unknown>>>) {
  let calls = 0;
  server.use(
    http.get(`${API}/bookings/me`, () => {
      const items = lists[Math.min(calls, lists.length - 1)];
      calls += 1;
      return HttpResponse.json({ items });
    }),
  );
  return () => calls;
}

/** Answers every cancel request with the given response and counts how many arrived. */
function serveCancel(respond: () => Response | Promise<Response>) {
  let calls = 0;
  server.use(
    http.post(`${API}/bookings/:id/cancel`, () => {
      calls += 1;
      return respond();
    }),
  );
  return () => calls;
}

function errorResponse(status: number, code: string, message: string) {
  return HttpResponse.json({ code, message }, { status });
}

function renderPage(clock: Clock = fixedClock(NOW)) {
  renderApp('/my-bookings', { auth: authAtTestTime, clock });
  return userEvent.setup();
}

const rowOf = (eventName: string) => {
  const row = screen.getByRole('heading', { level: 3, name: eventName }).closest('article');
  if (!row) throw new Error(`No row for ${eventName}`);
  return row;
};
const upcoming = () => screen.getByRole('region', { name: 'Upcoming' });
const past = () => screen.getByRole('region', { name: 'Past' });
const cancelButton = (reference = 'BK-000042') => screen.getByRole('button', { name: `Cancel booking ${reference}` });
const liveText = () =>
  screen
    .getAllByRole('status')
    .map((element) => element.textContent)
    .join(' ');

async function openCancelDialog(user: ReturnType<typeof userEvent.setup>, reference = 'BK-000042') {
  await user.click(await screen.findByRole('button', { name: `Cancel booking ${reference}` }));
  return screen.findByRole('dialog', { name: 'Cancel booking?' });
}

describe('my bookings: loading the list', () => {
  it('shows a loading message first and then the bookings from GET /bookings/me', async () => {
    serveBookings([booking()]);
    renderPage();

    expect(screen.getByText('Loading bookings')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 3, name: 'Late night jazz' })).toBeInTheDocument();
    expect(screen.queryByText('Loading bookings')).not.toBeInTheDocument();
    expect(document.title).toBe('My bookings — Almanac');
  });

  it('shows an empty state with a way to browse events when there are no bookings', async () => {
    serveBookings([]);
    renderPage();

    expect(await screen.findByText('You have no bookings yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse events' })).toHaveAttribute('href', '/events');
  });

  it('shows the error with a Retry button and recovers when the retry works', async () => {
    let calls = 0;
    server.use(
      http.get(`${API}/bookings/me`, () => {
        calls += 1;
        return calls === 1 ? errorResponse(500, 'INTERNAL', 'Something went wrong on our side. Try again in a moment.') : HttpResponse.json({ items: [booking()] });
      }),
    );
    const user = renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side. Try again in a moment.');
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('heading', { level: 3, name: 'Late night jazz' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the network message when the server cannot be reached', async () => {
    server.use(http.get(`${API}/bookings/me`, () => HttpResponse.error()));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(NETWORK_MESSAGE);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

describe('my bookings: what a row shows', () => {
  it('shows the event, local date and time, venue, reference, tickets, total and status of an upcoming booking', async () => {
    serveBookings([booking()]);
    renderPage();
    await screen.findByRole('heading', { level: 3, name: 'Late night jazz' });
    const row = within(rowOf('Late night jazz'));

    expect(within(upcoming()).getByRole('heading', { level: 3, name: 'Late night jazz' })).toBeInTheDocument();
    expect(row.getByText(`${formatDateTime(STARTS_AT)} · Town Hall`)).toBeInTheDocument();
    expect(row.getByText('BK-000042')).toBeInTheDocument();
    expect(row.getByText('2 tickets')).toBeInTheDocument();
    expect(row.getByText('₹68.00')).toBeInTheDocument();
    expect(row.getByText('Confirmed')).toBeInTheDocument();
    expect(row.getByRole('button', { name: 'Cancel booking BK-000042' })).toBeInTheDocument();
  });

  it('uses the singular for one ticket', async () => {
    serveBookings([booking({ tickets: 1, total_price: '34.00' })]);
    renderPage();
    await screen.findByRole('heading', { level: 3, name: 'Late night jazz' });

    expect(within(rowOf('Late night jazz')).getByText('1 ticket')).toBeInTheDocument();
  });

  it('puts a booking for an event that has started under Past as Completed, with no Cancel button', async () => {
    serveBookings([booking({ id: 18, event: { id: 2, name: 'Sinfonietta: Reich', venue: 'Southbank', starts_at: PAST_STARTS_AT } })]);
    renderPage();
    await screen.findByRole('heading', { level: 3, name: 'Sinfonietta: Reich' });
    const row = within(rowOf('Sinfonietta: Reich'));

    expect(within(past()).getByRole('heading', { level: 3, name: 'Sinfonietta: Reich' })).toBeInTheDocument();
    expect(row.getByText('Completed')).toBeInTheDocument();
    expect(row.getByText('BK-000018')).toBeInTheDocument();
    expect(row.queryByRole('button')).not.toBeInTheDocument();
  });

  it('puts a cancelled booking under Past as Cancelled even when its event is still ahead', async () => {
    serveBookings([cancelled()]);
    renderPage();
    await screen.findByRole('heading', { level: 3, name: 'Late night jazz' });
    const row = within(rowOf('Late night jazz'));

    expect(within(past()).getByRole('heading', { level: 3, name: 'Late night jazz' })).toBeInTheDocument();
    expect(row.getByText('Cancelled')).toBeInTheDocument();
    expect(row.queryByRole('button')).not.toBeInTheDocument();
  });

  it('treats an event starting exactly now as started', async () => {
    serveBookings([booking({ event: { id: 1, name: 'Late night jazz', venue: 'Town Hall', starts_at: NOW } })]);
    renderPage();
    await screen.findByRole('heading', { level: 3, name: 'Late night jazz' });

    expect(within(past()).getByText('Completed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Cancel booking/ })).not.toBeInTheDocument();
  });

  it('says there is nothing upcoming when every booking is past or cancelled', async () => {
    serveBookings([cancelled()]);
    renderPage();
    await screen.findByRole('heading', { level: 3, name: 'Late night jazz' });

    expect(within(upcoming()).getByText('No upcoming bookings.')).toBeInTheDocument();
  });

  it('lists upcoming bookings soonest first and past bookings most recent first', async () => {
    const soon = booking({ id: 1, event: { id: 1, name: 'Soon', venue: 'A', starts_at: '2030-06-02T10:00:00Z' } });
    const later = booking({ id: 2, event: { id: 2, name: 'Later', venue: 'B', starts_at: '2030-07-02T10:00:00Z' } });
    const longAgo = booking({ id: 3, event: { id: 3, name: 'Long ago', venue: 'C', starts_at: '2030-01-02T10:00:00Z' } });
    const lastWeek = booking({ id: 4, event: { id: 4, name: 'Last week', venue: 'D', starts_at: '2030-05-25T10:00:00Z' } });
    serveBookings([later, longAgo, soon, lastWeek]); // the server sends newest booking first
    renderPage();
    await screen.findByRole('heading', { level: 3, name: 'Soon' });
    const names = (section: HTMLElement) => within(section).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);

    expect(names(upcoming())).toEqual(['Soon', 'Later']);
    expect(names(past())).toEqual(['Last week', 'Long ago']);
  });

  it('copies the booking reference of an upcoming booking', async () => {
    serveBookings([booking()]);
    const user = renderPage();

    await user.click(await screen.findByRole('button', { name: 'Copy booking reference BK-000042' }));

    expect(await navigator.clipboard.readText()).toBe('BK-000042');
    expect(liveText()).toContain('Reference BK-000042 copied.');
  });
});

describe('my bookings: the cancel-until line', () => {
  it('appears only on bookings that can still be cancelled', async () => {
    serveBookings([
      booking(),
      booking({ id: 18, event: { id: 2, name: 'Started show', venue: 'Hall', starts_at: PAST_STARTS_AT } }),
      cancelled({ id: 7, event: { id: 3, name: 'Cancelled show', venue: 'Hall', starts_at: STARTS_AT } }),
    ]);
    renderPage();
    await screen.findByRole('heading', { level: 3, name: 'Late night jazz' });
    const line = `Cancel until ${formatDateTime(STARTS_AT)}`;

    expect(within(rowOf('Late night jazz')).getByText(line)).toBeInTheDocument();
    expect(within(rowOf('Started show')).queryByText(/Cancel until/)).not.toBeInTheDocument();
    expect(within(rowOf('Cancelled show')).queryByText(/Cancel until/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/Cancel until/)).toHaveLength(1);
  });
});

describe('my bookings: cancelling', () => {
  it('asks first, with the ticket count and event name, and makes no mention of refunds', async () => {
    serveBookings([booking()]);
    const user = renderPage();
    const dialog = await openCancelDialog(user);

    expect(within(dialog).getByText('Cancel 2 tickets for Late night jazz? The seats go back on sale immediately.')).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent(/refund/i);
  });

  it('uses the singular in the question for one ticket', async () => {
    serveBookings([booking({ tickets: 1 })]);
    const user = renderPage();
    const dialog = await openCancelDialog(user);

    expect(within(dialog).getByText('Cancel 1 ticket for Late night jazz? The seats go back on sale immediately.')).toBeInTheDocument();
  });

  it('keeps the booking and sends nothing when the person chooses Keep booking', async () => {
    serveBookings([booking()]);
    const requests = serveCancel(() => HttpResponse.json(cancelled()));
    const user = renderPage();
    const dialog = await openCancelDialog(user);

    await user.click(within(dialog).getByRole('button', { name: 'Keep booking' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Cancel booking?' })).not.toBeInTheDocument());
    expect(requests()).toBe(0);
    expect(within(upcoming()).getByText('Confirmed')).toBeInTheDocument();
    expect(cancelButton()).toBeInTheDocument();
  });

  it('cancels, moves the booking to Past as Cancelled, and announces the seats returned', async () => {
    serveBookings([booking()]);
    const requests = serveCancel(() => HttpResponse.json(cancelled()));
    const user = renderPage();
    const dialog = await openCancelDialog(user);

    await user.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Cancel booking?' })).not.toBeInTheDocument());
    expect(requests()).toBe(1);
    expect(within(past()).getByText('Cancelled')).toBeInTheDocument();
    expect(within(upcoming()).getByText('No upcoming bookings.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Cancel booking/ })).not.toBeInTheDocument();
    expect(liveText()).toContain('Booking cancelled. 2 seats returned.');
  });

  it('uses the singular when one seat is returned', async () => {
    serveBookings([booking({ tickets: 1 })]);
    serveCancel(() => HttpResponse.json(cancelled({ tickets: 1 })));
    const user = renderPage();
    const dialog = await openCancelDialog(user);

    await user.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));

    await waitFor(() => expect(liveText()).toContain('Booking cancelled. 1 seat returned.'));
  });

  it('sends one request on a double click and ignores Escape while it is pending', async () => {
    serveBookings([booking()]);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const requests = serveCancel(async () => {
      await gate;
      return HttpResponse.json(cancelled());
    });
    const user = renderPage();
    const dialog = await openCancelDialog(user);

    await user.dblClick(within(dialog).getByRole('button', { name: 'Cancel booking' }));

    const working = await within(dialog).findByRole('button', { name: 'Cancelling…' });
    expect(working).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Keep booking' })).toBeDisabled();
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(screen.getByRole('dialog', { name: 'Cancel booking?' })).toBeInTheDocument();

    release();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Cancel booking?' })).not.toBeInTheDocument());
    expect(requests()).toBe(1);
  });

  it('clears the cancelled message when the person starts another cancellation', async () => {
    const second = booking({ id: 43, event: { id: 2, name: 'Second show', venue: 'Hall', starts_at: '2030-06-03T14:00:00Z' } });
    serveBookings([booking(), second]);
    serveCancel(() => HttpResponse.json(cancelled()));
    const user = renderPage();
    const dialog = await openCancelDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));
    await waitFor(() => expect(liveText()).toContain('Booking cancelled. 2 seats returned.'));

    await user.click(cancelButton('BK-000043'));

    expect(liveText()).not.toContain('Booking cancelled.');
  });

  it.each([
    ['ALREADY_CANCELLED', 409, 'This booking has already been cancelled.'],
    ['EVENT_STARTED', 409, 'This event has already started, so the booking can no longer be cancelled.'],
    ['NOT_FOUND', 404, 'We could not find that booking.'],
  ])('shows the server message for %s, closes the dialog and refreshes the list', async (code, status, message) => {
    const calls = serveBookings([booking()], [cancelled()]);
    serveCancel(() => errorResponse(status, code, message));
    const user = renderPage();
    const dialog = await openCancelDialog(user);

    await user.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Cancel booking?' })).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    await waitFor(() => expect(calls()).toBe(2));
    expect(await within(past()).findByText('Cancelled')).toBeInTheDocument();
    expect(liveText()).not.toContain('Booking cancelled.');
  });

  it('keeps the dialog open on a network failure and lets the person try again', async () => {
    serveBookings([booking()]);
    server.use(http.post(`${API}/bookings/:id/cancel`, () => HttpResponse.error()));
    const user = renderPage();
    const dialog = await openCancelDialog(user);

    await user.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(NETWORK_MESSAGE);
    expect(screen.queryByText('Cancelled')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel booking' })).toBeEnabled();

    serveCancel(() => HttpResponse.json(cancelled()));
    await user.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Cancel booking?' })).not.toBeInTheDocument());
    expect(liveText()).toContain('Booking cancelled. 2 seats returned.');
  });
});

describe('my bookings: time passing', () => {
  it('turns an upcoming booking into a completed one without a refresh once its event starts', async () => {
    let now = Date.parse('2030-06-02T13:59:00Z');
    const clock: Clock = { now: () => new Date(now) };
    let tick: () => void = () => {};
    const realSetInterval = window.setInterval.bind(window);
    vi.spyOn(window, 'setInterval').mockImplementation(((handler: TimerHandler, delay?: number, ...args: unknown[]) => {
      if (delay === 30_000 && typeof handler === 'function') {
        tick = handler as () => void;
        return 0;
      }
      return realSetInterval(handler, delay, ...args);
    }) as typeof window.setInterval);
    serveBookings([booking()]);
    renderPage(clock);
    await screen.findByRole('button', { name: 'Cancel booking BK-000042' });

    now = Date.parse('2030-06-02T14:00:30Z');
    act(() => tick());

    expect(within(past()).getByText('Completed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Cancel booking/ })).not.toBeInTheDocument();
  });
});
