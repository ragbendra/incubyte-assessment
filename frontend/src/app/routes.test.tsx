import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { AUTH_STORAGE_KEY } from '../lib/auth-storage';
import { useApi } from '../lib/api-context';
import { server } from '../test/server';
import { adminAuth, renderApp, userAuth } from '../test/render';

const location = () => screen.getByTestId('location').textContent;

describe('route guards for logged-out visitors', () => {
  it('sends a visitor to /login and remembers where they were going', () => {
    renderApp('/events');
    expect(location()).toBe('/login?redirect=%2Fevents');
    expect(screen.getByRole('heading', { level: 1, name: /sign in/i })).toBeInTheDocument();
  });

  it('keeps the query string of the page they asked for', () => {
    renderApp('/my-bookings?tab=past');
    expect(location()).toBe('/login?redirect=%2Fmy-bookings%3Ftab%3Dpast');
  });

  it('sends a visitor away from /admin to /login too', () => {
    renderApp('/admin');
    expect(location()).toBe('/login?redirect=%2Fadmin');
  });

  it('lets a visitor see the login page', () => {
    renderApp('/login');
    expect(location()).toBe('/login');
    expect(screen.getByRole('heading', { level: 1, name: /sign in/i })).toBeInTheDocument();
  });

  it('shows Not found for an unknown path instead of the login page', () => {
    renderApp('/nowhere');
    expect(location()).toBe('/nowhere');
    expect(screen.getByRole('heading', { level: 1, name: /page not found/i })).toBeInTheDocument();
  });

  it('drops an expired stored session and treats the visitor as logged out', () => {
    renderApp('/events', { auth: { ...userAuth, expiresAt: Date.now() - 1000 } });
    expect(location()).toBe('/login?redirect=%2Fevents');
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
  });
});

describe('route guards for signed-in users', () => {
  it('sends / to /events', () => {
    renderApp('/', { auth: userAuth });
    expect(location()).toBe('/events');
    expect(screen.getByRole('heading', { level: 1, name: /what.s on/i })).toBeInTheDocument();
  });

  it('shows My bookings', () => {
    renderApp('/my-bookings', { auth: userAuth });
    expect(screen.getByRole('heading', { level: 1, name: /your bookings/i })).toBeInTheDocument();
  });

  it('keeps a signed-in user off the login page and sends them to /events', () => {
    renderApp('/login', { auth: userAuth });
    expect(location()).toBe('/events');
  });

  it('returns a signed-in user to the page named in a safe redirect', () => {
    renderApp('/login?redirect=%2Fmy-bookings', { auth: userAuth });
    expect(location()).toBe('/my-bookings');
  });

  it.each(['//evil.com', 'https://evil.com', '/\\evil.com'])(
    'ignores the unsafe redirect %s',
    (redirect) => {
      renderApp(`/login?redirect=${encodeURIComponent(redirect)}`, { auth: userAuth });
      expect(location()).toBe('/events');
    },
  );

  it('keeps ordinary users out of /admin with a message on the events page', () => {
    renderApp('/admin', { auth: userAuth });
    expect(location()).toBe('/events');
    expect(screen.getByText("You don't have access to that page.")).toBeInTheDocument();
  });

  it('lets an admin into /admin', () => {
    renderApp('/admin', { auth: adminAuth });
    expect(location()).toBe('/admin');
    expect(screen.getByRole('heading', { level: 1, name: /events programme/i })).toBeInTheDocument();
  });
});

describe('app shell', () => {
  it('shows the Admin link to admins only', () => {
    const { unmount } = renderApp('/events', { auth: userAuth });
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
    unmount();
    renderApp('/events', { auth: adminAuth });
    expect(screen.getAllByRole('link', { name: 'Admin' }).length).toBeGreaterThan(0);
  });

  it('shows who is signed in', () => {
    renderApp('/events', { auth: userAuth });
    expect(screen.getByText('claire@example.com')).toBeInTheDocument();
  });

  it('logs out, clears the session and lands on /login', async () => {
    renderApp('/events', { auth: userAuth });
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(location()).toBe('/login');
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
  });
});

describe('a rejected token', () => {
  function LoadEvents() {
    const api = useApi();
    return (
      <button type="button" onClick={() => void api.get('/events').catch(() => {})}>
        Load
      </button>
    );
  }

  it('clears the session and sends the user back to /login', async () => {
    server.use(
      http.get('http://localhost/api/events', () =>
        HttpResponse.json({ code: 'UNAUTHENTICATED', message: 'Sign in again.' }, { status: 401 }),
      ),
    );
    renderApp('/events', { auth: userAuth, extra: <LoadEvents /> });
    await userEvent.click(screen.getByRole('button', { name: 'Load' }));
    await waitFor(() => expect(location()).toBe('/login?redirect=%2Fevents'));
    expect(screen.getByText('Your session has expired. Sign in again.')).toBeInTheDocument();
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
  });
});
