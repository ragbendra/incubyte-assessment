import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiError, type FieldError } from '../lib/api';
import { useApi } from '../lib/api-context';
import { authFromLogin } from '../lib/auth-storage';
import { useAuth } from '../lib/auth';
import { useClock } from '../lib/clock';
import { useDocumentTitle } from '../lib/document-title';
import { formatTimezone } from '../lib/format';
import { safeRedirectPath } from '../lib/redirect';
import type { LoginResponse, User } from '../lib/types';
import { PageHeader } from './PageHeader';

// Stage 10 provides the screens' titles and places. Stages 11 to 15 fill them in.

function Page({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[1200px] flex-1 px-base py-2xl sm:px-xl">
      <div className="flex flex-col gap-xl">{children}</div>
    </div>
  );
}

function messageForField(fields: FieldError[] | undefined, name: string): string | undefined {
  for (const field of fields ?? []) {
    if ('field' in field && field.field === name) return field.message;
    if ('loc' in field && field.loc.at(-1) === name) return field.msg;
  }
  return undefined;
}

export function LoginPage() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const api = useApi();
  const { signIn } = useAuth();
  const clock = useClock();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const isRegister = mode === 'register';
  const screen = isRegister ? 'Create account' : 'Sign in';
  useDocumentTitle(screen);

  function selectMode(next: 'login' | 'register') {
    setMode(next);
    setShowPassword(false);
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      if (isRegister) await api.post<User>('/auth/register', { email, password });
      const response = await api.post<LoginResponse>('/auth/login', { email, password });
      signIn(authFromLogin(response, clock.now()));
      navigate(safeRedirectPath(params.get('redirect')), { replace: true });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught : new ApiError(0, 'NETWORK', "Can't reach the server. Check your connection and try again."));
    } finally {
      setPending(false);
    }
  }

  const emailError = error?.code === 'EMAIL_TAKEN' ? error.message : messageForField(error?.fields, 'email');
  const passwordError = messageForField(error?.fields, 'password');
  const formError = emailError || passwordError ? undefined : error?.message;

  return (
    <Page>
      <PageHeader
        kicker="Account counter"
        title={
          <>
            {screen} <em className="italic">to book</em>
          </>
        }
        description={isRegister ? 'Create an account to book tickets.' : 'Use your account, or create one in a single step.'}
      />
      <section className="w-full max-w-[480px] rounded border border-line bg-surface p-xl" aria-label="Account access">
        <div role="tablist" aria-label="Authentication mode" className="grid grid-cols-2 gap-xs rounded border border-line bg-paper p-xs">
          <button
            type="button"
            role="tab"
            aria-selected={!isRegister}
            aria-controls="auth-form"
            onClick={() => selectMode('login')}
            className={`min-h-[44px] rounded px-md py-sm font-body text-label-md ${!isRegister ? 'border border-muted bg-surface text-ink' : 'text-muted'}`}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isRegister}
            aria-controls="auth-form"
            onClick={() => selectMode('register')}
            className={`min-h-[44px] rounded px-md py-sm font-body text-label-md ${isRegister ? 'border border-muted bg-surface text-ink' : 'text-muted'}`}
          >
            Create account
          </button>
        </div>
        <form id="auth-form" className="mt-xl flex flex-col gap-lg" noValidate onSubmit={submit}>
          {formError && <p role="alert" className="font-body text-body-md text-error">{formError}</p>}
          <label className="flex flex-col gap-xs" htmlFor="auth-email">
            <span className="font-body text-label-md text-ink">Email address</span>
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              disabled={pending}
              aria-invalid={emailError ? true : undefined}
              aria-describedby={emailError ? 'auth-email-error' : undefined}
              onChange={(event) => setEmail(event.target.value)}
              className="min-h-[44px] rounded border border-muted bg-paper px-md py-sm font-body text-body-lg text-ink"
            />
            {emailError && <span id="auth-email-error" role="alert" className="font-body text-body-md text-error">{emailError}</span>}
          </label>
          <div className="flex flex-col gap-xs">
            <label className="font-body text-label-md text-ink" htmlFor="auth-password">Password</label>
            <span id="auth-password-hint" className="font-body text-body-md text-muted">8 to 128 characters</span>
            <span className="flex gap-sm">
              <input
                id="auth-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                value={password}
                disabled={pending}
                aria-invalid={passwordError ? true : undefined}
                aria-describedby={passwordError ? 'auth-password-hint auth-password-error' : 'auth-password-hint'}
                onChange={(event) => setPassword(event.target.value)}
                className="min-h-[44px] min-w-0 flex-1 rounded border border-muted bg-paper px-md py-sm font-body text-body-lg text-ink"
              />
              <button
                type="button"
                aria-pressed={showPassword}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                disabled={pending}
                onClick={() => setShowPassword((visible) => !visible)}
                className="min-h-[44px] rounded border border-muted px-md py-sm font-body text-label-md text-ink"
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </span>
            {passwordError && <span id="auth-password-error" role="alert" className="font-body text-body-md text-error">{passwordError}</span>}
          </div>
          <button
            type="submit"
            disabled={pending}
            className="min-h-[44px] rounded border border-primary bg-primary px-base py-sm font-body text-label-md text-on-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending ? `${isRegister ? 'Creating account' : 'Signing in'}…` : screen}
          </button>
        </form>
      </section>
    </Page>
  );
}

export function EventsPage() {
  useDocumentTitle('Events');
  const clock = useClock();
  return (
    <Page>
      <PageHeader
        kicker="Programme"
        title={
          <>
            What&rsquo;s <em className="italic">on</em>
          </>
        }
        description={`All times shown in your local timezone (${formatTimezone(clock.now())}).`}
      />
    </Page>
  );
}

export function MyBookingsPage() {
  useDocumentTitle('My bookings');
  const clock = useClock();
  return (
    <Page>
      <PageHeader
        title={
          <>
            Your <em className="italic">bookings</em>
          </>
        }
        description={`Upcoming and past reservations in your local timezone (${formatTimezone(clock.now())}).`}
      />
    </Page>
  );
}

export function AdminPage() {
  useDocumentTitle('Admin');
  return (
    <Page>
      <PageHeader
        kicker="Programme management"
        title={
          <>
            Events <em className="italic">programme</em>
          </>
        }
      />
    </Page>
  );
}

export function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <Page>
      <PageHeader
        title={
          <>
            Page <em className="italic">not found</em>
          </>
        }
        description="That address doesn't match anything here."
      />
      <Link
        to="/events"
        className="bg-surface text-ink border-muted hover:bg-paper inline-flex min-h-[44px] w-fit items-center justify-center rounded border px-base py-sm font-body text-label-md"
      >
        Back to events
      </Link>
    </Page>
  );
}
