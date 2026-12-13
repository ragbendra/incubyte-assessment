import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { fixedClock } from '../lib/clock';
import { formatDateTime } from '../lib/format';
import { server } from '../test/server';
import { renderApp, userAuth } from '../test/render';

const API = 'http://localhost/api';
const NOW = '2030-06-01T10:00:00Z';
const STARTS_AT = '2030-06-02T14:00:00Z';
const authAtTestTime = { ...userAuth, expiresAt: Date.parse('2031-01-01T00:00:00Z') };
const UNCERTAIN = "We couldn't confirm your booking. Check My bookings before trying again.";

function event(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    code: 'JAZZ-01',
    name: 'Late night jazz',
    venue: 'Town Hall',
    category: 'concert',
    starts_at: STARTS_AT,
    price: '34.00',
    seats_available: 14,
    ...overrides,
  };
}

function booking(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    event: { id: 1, name: 'Late night jazz', venue: 'Town Hall', starts_at: STARTS_AT },
    tickets: 2,
    total_price: '68.00',
    booked_at: NOW,
    status: 'confirmed',
    ...overrides,
  };
}

/** Serves GET /events. Each call returns the next list; the last list repeats. Returns the call counter. */
function serveEvents(...lists: Array<Array<Record<string, unknown>>>) {
  let calls = 0;
  server.use(
    http.get(`${API}/events`, () => {
      const items = lists[Math.min(calls, lists.length - 1)];
      calls += 1;
      return HttpResponse.json({ items });
    }),
  );
  return () => calls;
}

async function openDrawer() {
  renderApp('/events', { auth: authAtTestTime, clock: fixedClock(NOW) });
  const user = userEvent.setup();
  const bookButtons = await screen.findAllByRole('button', { name: 'Book' });
  const firstBookButton = bookButtons[0];
  if (!firstBookButton) throw new Error('No Book button on the page');
  await user.click(firstBookButton);
  const dialog = await screen.findByRole('dialog', { name: 'Book tickets' });
  return { user, dialog };
}

const quantity = (dialog: HTMLElement) => within(dialog).getByRole('textbox', { name: 'Quantity' });
const confirmButton = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: /^Book(ing)?\b/ });
const increase = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: 'Increase tickets' });
const decrease = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: 'Decrease tickets' });

describe('booking drawer: opening and quantity', () => {
  it('opens for the chosen event with one ticket selected and the PRD cancellation wording', async () => {
    serveEvents([event()]);
    const { dialog } = await openDrawer();

    expect(dialog).toHaveAttribute('data-variant', 'drawer');
    expect(within(dialog).getByRole('heading', { name: 'Late night jazz' })).toBeInTheDocument();
    expect(within(dialog).getByText(formatDateTime(STARTS_AT), { exact: false })).toBeInTheDocument();
    expect(within(dialog).getByText(/Town Hall/)).toBeInTheDocument();
    expect(within(dialog).getByText('14 seats left')).toBeInTheDocument();
    expect(quantity(dialog)).toHaveValue('1');
    expect(quantity(dialog)).toHaveAttribute('inputmode', 'numeric');
    expect(confirmButton(dialog)).toHaveAccessibleName('Book 1 ticket');
    expect(within(dialog).getByText('You can cancel until the event starts.')).toBeInTheDocument();
    expect(within(dialog).queryByText(/2 hours/)).not.toBeInTheDocument();
  });

  it('keeps the live total in step with the quantity and uses plural-aware wording', async () => {
    serveEvents([event({ price: '0.10' })]);
    const { user, dialog } = await openDrawer();

    expect(within(dialog).getByText('₹0.10 × 1 ticket')).toBeInTheDocument();
    expect(within(dialog).getByText('₹0.10')).toBeInTheDocument();

    await user.click(increase(dialog));
    await user.click(increase(dialog));

    expect(quantity(dialog)).toHaveValue('3');
    expect(within(dialog).getByText('₹0.10 × 3 tickets')).toBeInTheDocument();
    expect(within(dialog).getByText('₹0.30')).toBeInTheDocument();
    expect(confirmButton(dialog)).toHaveAccessibleName('Book 3 tickets');

    await user.click(decrease(dialog));
    expect(within(dialog).getByText('₹0.10 × 2 tickets')).toBeInTheDocument();
  });

  it('disables the stepper buttons at 1 and at the seats left', async () => {
    serveEvents([event({ seats_available: 3 })]);
    const { user, dialog } = await openDrawer();

    expect(decrease(dialog)).toBeDisabled();
    expect(increase(dialog)).toBeEnabled();

    await user.click(increase(dialog));
    await user.click(increase(dialog));

    expect(quantity(dialog)).toHaveValue('3');
    expect(increase(dialog)).toBeDisabled();
    expect(decrease(dialog)).toBeEnabled();
  });

  it('shows singular wording and no room to change the quantity when one seat is left', async () => {
    serveEvents([event({ seats_available: 1 })]);
    const { dialog } = await openDrawer();

    expect(within(dialog).getByText('1 seat left')).toBeInTheDocument();
    expect(decrease(dialog)).toBeDisabled();
    expect(increase(dialog)).toBeDisabled();
  });

  it('corrects typed quantities to a whole number from 1 to the seats left', async () => {
    serveEvents([event({ seats_available: 4 })]);
    const { user, dialog } = await openDrawer();
    const input = quantity(dialog);

    await user.clear(input);
    await user.type(input, '99');
    expect(input).toHaveValue('4');
    expect(within(dialog).getByText('₹136.00')).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, '0');
    expect(input).toHaveValue('1');

    await user.type(input, 'ab.-');
    expect(input).toHaveValue('1'); // letters, dots and signs are dropped

    await user.clear(input);
    expect(confirmButton(dialog)).toBeDisabled(); // nothing to book while the field is empty
    await user.tab();
    expect(input).toHaveValue('1');
    expect(confirmButton(dialog)).toBeEnabled();
  });
});

describe('booking drawer: what the person sees before booking', () => {
  it('describes the event, shows its code and who the booking is for', async () => {
    serveEvents([event()]);
    const { dialog } = await openDrawer();

    expect(within(dialog).getByRole('heading', { name: 'About this event' })).toBeInTheDocument();
    expect(within(dialog).getByText(/live music performance/i)).toBeInTheDocument();
    expect(within(dialog).getByText('JAZZ-01')).toBeInTheDocument();
    expect(within(dialog).getByText('claire@example.com')).toBeInTheDocument();
  });
});

describe('booking drawer: success', () => {
  it('sends the ticket count as an integer and shows the server total, not the client calculation', async () => {
    serveEvents([event()]);
    const booked = vi.fn();
    server.use(
      http.post(`${API}/events/1/book`, async ({ request }) => {
        booked({ body: await request.json(), authorization: request.headers.get('Authorization') });
        // Deliberately different from 34.00 x 2 = 68.00, to prove the screen shows what the server stored.
        return HttpResponse.json(booking({ total_price: '60.00' }), { status: 201 });
      }),
    );
    const { user, dialog } = await openDrawer();

    await user.click(increase(dialog));
    expect(within(dialog).getByText('₹68.00')).toBeInTheDocument();
    await user.click(confirmButton(dialog));

    expect(await within(dialog).findByText('Confirmed')).toBeInTheDocument();
    expect(booked).toHaveBeenCalledExactlyOnceWith({ body: { tickets: 2 }, authorization: 'Bearer user-token' });
    expect(within(dialog).getByText('BK-000042')).toBeInTheDocument();
    expect(within(dialog).getByText('2 tickets')).toBeInTheDocument();
    expect(within(dialog).getByText('₹60.00')).toBeInTheDocument();
    expect(within(dialog).queryByText('₹68.00')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox', { name: 'Quantity' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'View my bookings' })).toHaveAttribute('href', '/my-bookings');
  });

  it('copies the booking reference', async () => {
    serveEvents([event()]);
    server.use(http.post(`${API}/events/1/book`, () => HttpResponse.json(booking(), { status: 201 })));
    const { user, dialog } = await openDrawer();

    await user.click(confirmButton(dialog));
    await user.click(await within(dialog).findByRole('button', { name: 'Copy booking reference BK-000042' }));

    expect(await navigator.clipboard.readText()).toBe('BK-000042');
  });

  it('refreshes the list in place while the drawer is open, hands focus back to the Book button, and reopens on a fresh form', async () => {
    let listCalls = 0;
    let releaseRefetch: () => void = () => {};
    const refetchGate = new Promise<void>((resolve) => {
      releaseRefetch = resolve;
    });
    server.use(
      http.get(`${API}/events`, async () => {
        listCalls += 1;
        if (listCalls === 1) return HttpResponse.json({ items: [event({ seats_available: 4 })] });
        await refetchGate; // hold the refetch open so the in-between state can be seen
        return HttpResponse.json({ items: [event({ seats_available: 2 })] });
      }),
      http.post(`${API}/events/1/book`, () => HttpResponse.json(booking(), { status: 201 })),
    );
    const { user, dialog } = await openDrawer();

    await user.click(increase(dialog));
    await user.click(confirmButton(dialog));
    await within(dialog).findByText('Confirmed');
    await waitFor(() => expect(listCalls).toBe(2));

    // While the refetch is pending the old list stays on screen: no loading placeholder, no lost button.
    expect(screen.queryByText('Loading events')).not.toBeInTheDocument();
    const programme = screen.getByRole('region', { name: 'Events programme' });
    expect(within(programme).getByText('4 seats left')).toBeInTheDocument();

    releaseRefetch();
    expect(await within(programme).findByText('2 seats left')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Book' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Book' }));
    const reopened = await screen.findByRole('dialog', { name: 'Book tickets' });
    expect(quantity(reopened)).toHaveValue('1');
    expect(within(reopened).getByText('2 seats left')).toBeInTheDocument();
    expect(within(reopened).queryByText('Confirmed')).not.toBeInTheDocument();
  });

  it('closes on Escape without booking anything', async () => {
    serveEvents([event()]);
    const booked = vi.fn();
    server.use(
      http.post(`${API}/events/1/book`, () => {
        booked();
        return HttpResponse.json(booking(), { status: 201 });
      }),
    );
    const { user, dialog } = await openDrawer();
    await user.click(increase(dialog));

    fireEvent(dialog, new Event('cancel', { cancelable: true }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(booked).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Book' }));
    expect(quantity(await screen.findByRole('dialog', { name: 'Book tickets' }))).toHaveValue('1');
  });
});

describe('booking drawer: one request at a time', () => {
  it('sends a single request on a double click and locks the drawer until it finishes', async () => {
    serveEvents([event()]);
    let requests = 0;
    const releases: Array<() => void> = [];
    server.use(
      http.post(`${API}/events/1/book`, async () => {
        requests += 1;
        await new Promise<void>((resolve) => releases.push(resolve));
        return HttpResponse.json(booking(), { status: 201 });
      }),
    );
    const { user, dialog } = await openDrawer();

    await user.dblClick(confirmButton(dialog));

    await waitFor(() => expect(requests).toBe(1));
    expect(within(dialog).getByRole('button', { name: 'Booking…' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeDisabled();
    expect(quantity(dialog)).toBeDisabled();
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(screen.getByRole('dialog', { name: 'Book tickets' })).toBeInTheDocument();

    for (const release of releases) release();
    expect(await within(dialog).findByText('Confirmed')).toBeInTheDocument();
    expect(requests).toBe(1);
  });
});

describe('booking drawer: failures the server decides', () => {
  it('keeps the server message for not enough seats, lowers the quantity to what is left, and refetches', async () => {
    const calls = serveEvents([event({ seats_available: 5 })], [event({ seats_available: 3 })]);
    let callsAtBooking = 0;
    server.use(
      http.post(`${API}/events/1/book`, () => {
        callsAtBooking = calls();
        return HttpResponse.json(
          { code: 'INSUFFICIENT_SEATS', message: 'Not enough seats are available.', details: { seats_available: 3 } },
          { status: 409 },
        );
      }),
    );
    const { user, dialog } = await openDrawer();

    await user.clear(quantity(dialog));
    await user.type(quantity(dialog), '5');
    await user.click(confirmButton(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Not enough seats are available.');
    expect(within(dialog).getByText('3 seats left')).toBeInTheDocument();
    expect(quantity(dialog)).toHaveValue('3');
    expect(increase(dialog)).toBeDisabled();
    expect(confirmButton(dialog)).toBeEnabled();
    await waitFor(() => expect(calls()).toBeGreaterThan(callsAtBooking));
  });

  it('shows a sold-out result and offers no booking when no seats are left', async () => {
    serveEvents([event({ seats_available: 2 })], [event({ seats_available: 0 })]);
    server.use(
      http.post(`${API}/events/1/book`, () =>
        HttpResponse.json(
          { code: 'INSUFFICIENT_SEATS', message: 'This event is sold out.', details: { seats_available: 0 } },
          { status: 409 },
        ),
      ),
    );
    const { user, dialog } = await openDrawer();

    await user.click(confirmButton(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This event is sold out.');
    expect(within(dialog).getByText('0 seats left')).toBeInTheDocument();
    expect(confirmButton(dialog)).toBeDisabled();
    expect(increase(dialog)).toBeDisabled();
    expect(decrease(dialog)).toBeDisabled();
  });

  it.each([
    ['EVENT_STARTED', 409, 'This event has already started.'],
    ['NOT_FOUND', 404, 'Event not found.'],
  ])('shows the server message for %s, stops further booking, and refetches', async (code, status, message) => {
    // The client clock says the event is upcoming, so the request is sent and the server decides.
    const calls = serveEvents([event()], []);
    let callsAtBooking = 0;
    server.use(
      http.post(`${API}/events/1/book`, () => {
        callsAtBooking = calls();
        return HttpResponse.json({ code, message }, { status });
      }),
    );
    const { user, dialog } = await openDrawer();

    await user.click(confirmButton(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(confirmButton(dialog)).toBeDisabled();
    await waitFor(() => expect(calls()).toBeGreaterThan(callsAtBooking));
    // The event has left the list, but the open drawer keeps showing what the person was booking.
    expect(await screen.findByText('No upcoming events.')).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: 'Late night jazz' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('booking drawer: network failure', () => {
  it('says the booking could not be confirmed, keeps the quantity, and allows another attempt', async () => {
    serveEvents([event()]);
    server.use(http.post(`${API}/events/1/book`, () => HttpResponse.error()));
    const { user, dialog } = await openDrawer();

    await user.click(increase(dialog));
    await user.click(confirmButton(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(UNCERTAIN);
    expect(within(dialog).queryByText('Confirmed')).not.toBeInTheDocument();
    expect(quantity(dialog)).toHaveValue('2');
    expect(confirmButton(dialog)).toBeEnabled();

    server.use(http.post(`${API}/events/1/book`, () => HttpResponse.json(booking(), { status: 201 })));
    await user.click(confirmButton(dialog));

    expect(await within(dialog).findByText('Confirmed')).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  });
});
