import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { ApiProvider } from '../lib/api-context';
import { AuthProvider } from '../lib/auth';
import { ClockProvider, systemClock, type Clock } from '../lib/clock';
import { AdminPage } from './AdminPage';
import { AppShell } from './AppShell';
import { RequireAdmin, RequireAuth, RequireGuest } from './guards';
import { EventsPage } from './EventsPage';
import { LoginPage } from './LoginPage';
import { MyBookingsPage } from './MyBookingsPage';
import { NotFoundPage } from './pages';

export function AppProviders({ children, clock = systemClock }: { children: ReactNode; clock?: Clock }) {
  return (
    <ClockProvider clock={clock}>
      <AuthProvider>
        <ApiProvider>{children}</ApiProvider>
      </AuthProvider>
    </ClockProvider>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/events" replace />} />
        <Route element={<RequireGuest />}>
          <Route path="login" element={<LoginPage />} />
        </Route>
        <Route element={<RequireAuth />}>
          <Route path="events" element={<EventsPage />} />
          <Route path="my-bookings" element={<MyBookingsPage />} />
          <Route element={<RequireAdmin />}>
            <Route path="admin" element={<AdminPage />} />
          </Route>
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <AppProviders>
      <AppRoutes />
    </AppProviders>
  );
}
