import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router';
import { useAuth } from '../lib/auth';
import { safeRedirectPath } from '../lib/redirect';

export const NO_ACCESS_MESSAGE = "You don't have access to that page.";

/** Logged-in pages. Visitors go to /login and come back to where they were headed. */
export function RequireAuth() {
  const { auth, signedOutByUser } = useAuth();
  const location = useLocation();
  if (auth) return <Outlet />;
  if (signedOutByUser) return <Navigate to="/login" replace />;
  const here = location.pathname + location.search + location.hash;
  return <Navigate to={`/login?redirect=${encodeURIComponent(here)}`} replace />;
}

/** The login page is for logged-out visitors only. */
export function RequireGuest() {
  const { auth } = useAuth();
  const [params] = useSearchParams();
  if (auth) return <Navigate to={safeRedirectPath(params.get('redirect'))} replace />;
  return <Outlet />;
}

/** Admin pages. Everyone else goes to /events with a message. Must sit inside RequireAuth. */
export function RequireAdmin() {
  const { auth } = useAuth();
  if (auth?.user.role !== 'admin') {
    return <Navigate to="/events" replace state={{ notice: NO_ACCESS_MESSAGE }} />;
  }
  return <Outlet />;
}
