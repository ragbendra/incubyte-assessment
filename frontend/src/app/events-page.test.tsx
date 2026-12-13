import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { fixedClock } from '../lib/clock';
import { formatDayHeading } from '../lib/format';
import { server } from '../test/server';
import { renderApp, userAuth } from '../test/render';

const API = 'http://localhost/api';
const NOW = '2030-06-01T10:00:00Z';
const authAtTestTime = { ...userAuth, expiresAt: Date.parse('2031-01-01T00:00:00Z') };

function event(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    code: 'JAZZ-01',
    name: 'Late night jazz',
    venue: 'Town Hall',
    category: 'concert',
    starts_at: '2030-06-02T14:00:00Z',
    price: '34.00',
    seats_available: 4,
    ...overrides,
  };
}

describe('events screen', () => {
  it('shows a labelled loading placeholder, then groups local-day results with local image assets and seat status', async () => {
    let resolve: ((response: HttpResponse<Record<string, unknown>>) => void) | undefined;
    server.use(
      http.get(`${API}/events`, () =>
        new Promise<HttpResponse<Record<string, unknown>>>((done) => {
          resolve = done;
        }),
      ),
    );
    renderApp('/events', { auth: authAtTestTime, clock: fixedClock(NOW) });

    expect(screen.getByText('Loading events', { selector: '.sr-only' })).toBeInTheDocument();

    await waitFor(() => expect(resolve).toBeDefined());
    resolve?.(HttpResponse.json({ items: [event(), event({ id: 2, name: 'Sold-out play', category: 'theatre', seats_available: 0 })] }));

    expect(await screen.findByRole('heading', { name: formatDayHeading('2030-06-02T14:00:00Z') })).toBeInTheDocument();
    expect(screen.getByText('2 upcoming')).toBeInTheDocument();
    expect(screen.getByText('4 seats left')).toBeInTheDocument();
    expect(screen.getByText('Few seats left')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sold out' })).toBeDisabled();

    const image = screen.getByRole('img', { name: /concert/i });
    expect(image).toHaveAttribute('src', expect.not.stringMatching(/^https?:/));
    expect(image).toHaveAttribute('width');
    expect(image).toHaveAttribute('height');
    expect(image).toHaveAttribute('loading', 'lazy');
  });

  it('shows selectable stats derived from the returned events', async () => {
    server.use(
      http.get(`${API}/events`, () =>
        HttpResponse.json({
          items: [
            event({ id: 1, seats_available: 42 }),
            event({ id: 2, seats_available: 7 }),
            event({ id: 3, seats_available: 0 }),
          ],
        }),
      ),
    );
    renderApp('/events', { auth: authAtTestTime, clock: fixedClock(NOW) });

    expect(await screen.findByRole('button', { name: '3 upcoming' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '1 filling fast' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: '1 sold out' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('uses clear, non-redundant labels for upcoming events', async () => {
    server.use(
      http.get(`${API}/events`, () =>
        HttpResponse.json({
          items: [
            event({ id: 1, name: 'The Full House', seats_available: 0 }),
            event({ id: 2, name: 'One remaining', seats_available: 1 }),
            event({ id: 3, name: 'Open programme', seats_available: 42 }),
          ],
        }),
      ),
    );
    renderApp('/events', { auth: authAtTestTime, clock: fixedClock(NOW) });

    expect(await screen.findByText('The Full House')).toBeInTheDocument();
    expect(screen.getByText('1 seat left')).toBeInTheDocument();
    const bookButtons = screen.getAllByRole('button', { name: 'Book' });
    expect(bookButtons).toHaveLength(2);
    for (const button of bookButtons) expect(button).toBeEnabled();
    expect(screen.queryByText('Open')).not.toBeInTheDocument();
    const soldOutBadge = screen.getAllByText('Sold out').find((element) => element.classList.contains('bg-sold-out'));
    expect(soldOutBadge).toHaveClass('text-on-error');
    expect(screen.getByRole('heading', { name: /what's on, soon/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'My bookings ↗' })).not.toBeInTheDocument();
    expect(screen.getAllByText(/^\d{2}:\d{2}$/)).toHaveLength(3);
    expect(screen.getByLabelText('From date')).toHaveValue('');
    expect(screen.getByLabelText('To date')).toHaveValue('');
  });

  it('shows an error state and retries the failed request', async () => {
    const retry = vi.fn();
    server.use(http.get(`${API}/events`, () => HttpResponse.error()));
    renderApp('/events', { auth: authAtTestTime, clock: fixedClock(NOW) });

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    server.use(
      http.get(`${API}/events`, () => {
        retry();
        return HttpResponse.json({ items: [event()] });
      }),
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(retry).toHaveBeenCalledOnce());
    expect(await screen.findByText('Late night jazz')).toBeInTheDocument();
  });

  it('distinguishes an empty programme from an empty filtered result', async () => {
    server.use(http.get(`${API}/events`, () => HttpResponse.json({ items: [] })));
    renderApp('/events', { auth: authAtTestTime, clock: fixedClock(NOW) });

    expect(await screen.findByText('No upcoming events.')).toBeInTheDocument();
  });

  it('debounces search, keeps filters in the URL, and renders a no-match state', async () => {
    const requested = vi.fn();
    server.use(
      http.get(`${API}/events`, () => HttpResponse.json({ items: [event()] })),
      http.get(`${API}/events/search`, ({ request }) => {
        requested(new URL(request.url).searchParams.get('q'));
        return HttpResponse.json({ items: [] });
      }),
    );
    renderApp('/events', { auth: authAtTestTime, clock: fixedClock(NOW) });

    await screen.findByText('Late night jazz');
    await userEvent.setup().type(screen.getByRole('searchbox', { name: 'Search events' }), 'opera');

    await waitFor(() => expect(requested).toHaveBeenCalledWith('opera'), { timeout: 500 });
    expect(await screen.findByText('No events match your current filters.')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('q=opera');
  });

  it('does not request an invalid date or price range, and offers clearable real filter inputs and date shortcuts', async () => {
    const search = vi.fn();
    server.use(
      http.get(`${API}/events`, () => HttpResponse.json({ items: [event()] })),
      http.get(`${API}/events/search`, () => {
        search();
        return HttpResponse.json({ items: [] });
      }),
    );
    renderApp('/events', { auth: authAtTestTime, clock: fixedClock(NOW) });
    await screen.findByText('Late night jazz');

    const user = userEvent.setup();
    await user.type(screen.getByLabelText('From date'), '2030-06-10');
    await user.type(screen.getByLabelText('To date'), '2030-06-02');

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(search).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Minimum price')).toHaveAttribute('type', 'number');
    expect(screen.getByLabelText('Maximum price')).toHaveAttribute('type', 'number');
    expect(screen.getByRole('button', { name: 'Today' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next 7 days' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });
});
