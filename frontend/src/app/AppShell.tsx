import { useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { CalendarIcon, SlidersIcon, TicketIcon } from '../components/icons';
import { useAuth } from '../lib/auth';
import { useClock } from '../lib/clock';
import { formatTimezone } from '../lib/format';

const focusOnDark = 'focus-visible:outline-marigold';

function Brand() {
  return (
    <Link to="/events" className={`flex min-h-[44px] items-center gap-sm rounded ${focusOnDark}`}>
      <span className="h-sm w-sm shrink-0 rounded-sm bg-marigold" aria-hidden="true" />
      <span className="font-mono text-mono-md tracking-tight text-on-indigo">Almanac</span>
    </Link>
  );
}

function Header() {
  const { auth, signOut } = useAuth();
  const isAdmin = auth?.user.role === 'admin';
  const navClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex min-h-[44px] items-center rounded font-body text-label-md transition-colors duration-150 ${focusOnDark} ${
      isActive
        ? 'text-on-indigo underline decoration-marigold decoration-2 underline-offset-[6px]'
        : 'text-on-indigo/80 hover:text-on-indigo'
    }`;

  return (
    <header className="border-b border-indigo bg-indigo text-on-indigo">
      <div className="mx-auto flex h-[56px] max-w-[1200px] items-center justify-between gap-base px-base sm:px-xl">
        <div className="flex items-center gap-2xl">
          <Brand />
          {auth && (
            <nav aria-label="Primary" className="hidden items-center gap-xl whitespace-nowrap md:flex">
              <NavLink to="/events" className={navClass}>
                Events
              </NavLink>
              <NavLink to="/my-bookings" className={navClass}>
                My bookings
              </NavLink>
              {isAdmin && (
                <NavLink to="/admin" className={navClass}>
                  Admin
                </NavLink>
              )}
            </nav>
          )}
        </div>
        {auth ? (
          <div className="flex items-center gap-md whitespace-nowrap">
            <span className="hidden font-body text-body-md text-on-indigo/80 sm:inline">{auth.user.full_name || auth.user.email}</span>
            <button
              type="button"
              onClick={signOut}
              className={`inline-flex min-h-[44px] items-center rounded font-body text-label-md text-on-indigo/90 transition-colors duration-150 hover:text-on-indigo ${focusOnDark}`}
            >
              Log out
            </button>
          </div>
        ) : (
          <span className="font-mono text-mono-sm tracking-wider text-on-indigo/80 uppercase">Box Office</span>
        )}
      </div>
    </header>
  );
}

function Footer() {
  const { auth } = useAuth();
  const clock = useClock();
  return (
    <footer className={`mt-auto border-t border-indigo bg-indigo text-on-indigo ${auth ? 'hidden md:block' : ''}`}>
      <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-base px-base py-base sm:px-xl">
        <span className="font-mono text-mono-sm text-on-indigo/70">© 2026 Almanac</span>
        <span className="font-mono text-mono-sm tracking-wider text-on-indigo/75 uppercase">
          Times in {formatTimezone(clock.now())}
        </span>
      </div>
    </footer>
  );
}

function TabBar() {
  const { auth } = useAuth();
  if (!auth) return null;
  const isAdmin = auth.user.role === 'admin';
  const tabClass = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-[56px] flex-col items-center justify-center gap-xs py-xs transition-colors duration-150 ${focusOnDark} ${
      isActive ? 'text-marigold' : 'text-on-indigo/80 hover:text-on-indigo'
    }`;
  return (
    <nav
      aria-label="Mobile navigation"
      className={`fixed inset-x-0 bottom-0 z-20 grid border-t border-on-indigo/15 bg-indigo pb-[env(safe-area-inset-bottom)] text-on-indigo md:hidden ${
        isAdmin ? 'grid-cols-3' : 'grid-cols-2'
      }`}
    >
      <NavLink to="/events" className={tabClass}>
        <CalendarIcon />
        <span className="font-body text-body-md">Events</span>
      </NavLink>
      <NavLink to="/my-bookings" className={tabClass}>
        <TicketIcon />
        <span className="font-body text-body-md">My bookings</span>
      </NavLink>
      {isAdmin && (
        <NavLink to="/admin" className={tabClass}>
          <SlidersIcon />
          <span className="font-body text-body-md">Admin</span>
        </NavLink>
      )}
    </nav>
  );
}

/** Shows a one-off message passed along by a redirect, such as "no access". */
function Notice() {
  const { state } = useLocation() as { state: { notice?: string } | null };
  return (
    <div role="status" aria-live="polite" className="mx-auto w-full max-w-[1200px] px-base sm:px-xl">
      {state?.notice && (
        <p className="mt-base rounded border border-line bg-error-surface p-base font-body text-body-md text-on-error-surface">
          {state.notice}
        </p>
      )}
    </div>
  );
}

export function AppShell() {
  const { auth } = useAuth();
  const { pathname } = useLocation();
  const previousPath = useRef(pathname);

  // After a navigation, move focus to the page title so keyboard and screen reader users start at the top.
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
    window.scrollTo?.({ top: 0 });
  }, [pathname]);

  return (
    <div className={`flex min-h-screen flex-col ${auth ? 'pb-[56px] md:pb-0' : ''}`}>
      <Header />
      <Notice />
      <main className="flex flex-1 flex-col">
        <Outlet />
      </main>
      <Footer />
      <TabBar />
    </div>
  );
}
