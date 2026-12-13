import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { AppProviders, AppRoutes } from '../app/App';
import { saveAuth, type Auth } from '../lib/auth-storage';
import { systemClock, type Clock } from '../lib/clock';

const HOUR = 60 * 60 * 1000;

export const userAuth: Auth = {
  token: 'user-token',
  user: { id: 1, email: 'claire@example.com', role: 'user' },
  expiresAt: Date.now() + HOUR,
};

export const adminAuth: Auth = {
  token: 'admin-token',
  user: { id: 2, email: 'admin@example.com', role: 'admin' },
  expiresAt: Date.now() + HOUR,
};

/** Shows where the router currently is, so tests can assert on redirects. */
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

/** Renders the whole app at a path. `auth` is placed in storage first, as after a page load. */
export function renderApp(path: string, options: { auth?: Auth; extra?: ReactNode; clock?: Clock } = {}) {
  if (options.auth) saveAuth(options.auth);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppProviders clock={options.clock ?? systemClock}>
        <AppRoutes />
        {options.extra}
      </AppProviders>
      <LocationProbe />
    </MemoryRouter>,
  );
}
