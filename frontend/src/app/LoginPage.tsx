import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ApiError, type FieldError } from '../lib/api';
import { useApi } from '../lib/api-context';
import { useAuth } from '../lib/auth';
import { authFromLogin } from '../lib/auth-storage';
import { useClock } from '../lib/clock';
import { useDocumentTitle } from '../lib/document-title';
import { safeRedirectPath } from '../lib/redirect';
import type { LoginResponse, User } from '../lib/types';
import { PageHeader } from './PageHeader';

type Mode = 'login' | 'register';
type Field = 'fullName' | 'email' | 'password' | 'confirm';
type FieldErrors = Partial<Record<Field, string>>;

const EMPTY = { fullName: '', email: '', password: '', confirm: '' };
const UNREACHABLE = "Can't reach the server. Check your connection and try again.";
const inputClass =
  'min-h-[44px] w-full rounded border border-muted bg-paper px-md py-sm font-body text-body-lg text-ink';

/** Catches obvious mistakes before a request is sent. The server still validates everything. */
function checkForm(mode: Mode, values: typeof EMPTY): FieldErrors {
  const errors: FieldErrors = {};
  if (!values.email.trim()) errors.email = 'Enter your email address.';
  if (mode === 'login') {
    if (!values.password) errors.password = 'Enter your password.';
    return errors;
  }
  if (!values.fullName.trim()) errors.fullName = 'Enter your full name.';
  if (values.email.trim() && !/^\S+@\S+\.\S+$/.test(values.email.trim())) {
    errors.email = 'Enter a valid email address.';
  }
  if (values.password.length < 8 || values.password.length > 128) {
    errors.password = 'Use 8 to 128 characters.';
  } else if (values.confirm !== values.password) {
    errors.confirm = 'The passwords do not match.';
  }
  return errors;
}

function messageForField(fields: FieldError[] | undefined, name: string): string | undefined {
  for (const field of fields ?? []) {
    if ('field' in field && field.field === name) return field.message;
    if ('loc' in field && field.loc.at(-1) === name) return field.msg;
  }
  return undefined;
}

function serverFieldErrors(error: ApiError): FieldErrors {
  return {
    fullName: messageForField(error.fields, 'full_name'),
    email: error.code === 'EMAIL_TAKEN' ? error.message : messageForField(error.fields, 'email'),
    password: messageForField(error.fields, 'password'),
  };
}

export function LoginPage() {
  const [mode, setMode] = useState<Mode>('login');
  const [values, setValues] = useState(EMPTY);
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const api = useApi();
  const { signIn, sessionExpired } = useAuth();
  const clock = useClock();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const isRegister = mode === 'register';
  const screenName = isRegister ? 'Create account' : 'Sign in';
  useDocumentTitle(screenName);

  function selectMode(next: Mode) {
    setMode(next);
    setShowPassword(false);
    setErrors({});
    setFormError(null);
    setCreated(false);
    setValues((current) => ({ ...current, password: '', confirm: '' }));
  }

  function update(field: Field, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function register() {
    const { email, password, fullName } = values;
    await api.post<User>('/auth/register', { email, password, full_name: fullName.trim() });
    selectMode('login');
    setCreated(true);
    // Wait for the re-enabled field before moving focus to it.
    window.setTimeout(() => passwordRef.current?.focus(), 0);
  }

  async function logIn() {
    const { email, password } = values;
    const response = await api.post<LoginResponse>('/auth/login', { email, password });
    signIn(authFromLogin(response, clock.now()));
    navigate(safeRedirectPath(params.get('redirect')), { replace: true });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const problems = checkForm(mode, values);
    setErrors(problems);
    setFormError(null);
    setCreated(false);
    if (Object.keys(problems).length > 0) return;
    setPending(true);
    try {
      await (isRegister ? register() : logIn());
    } catch (caught) {
      if (!(caught instanceof ApiError)) {
        setFormError(UNREACHABLE);
      } else {
        const fromServer = serverFieldErrors(caught);
        setErrors(fromServer);
        if (!Object.values(fromServer).some(Boolean)) setFormError(caught.message);
      }
    } finally {
      setPending(false);
    }
  }

  function field(
    name: Field,
    label: string,
    options: { type: string; autoComplete: string; hint?: string },
    action?: ReactNode,
  ) {
    const id = `auth-${name}`;
    const error = errors[name];
    const described = [options.hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
    return (
      <div className="flex flex-col gap-xs">
        <label className="font-body text-label-md text-ink" htmlFor={id}>
          {label}
        </label>
        <div className="flex gap-sm">
          <input
            id={id}
            ref={name === 'password' ? passwordRef : undefined}
            name={name}
            type={options.type}
            autoComplete={options.autoComplete}
            value={values[name]}
            disabled={pending}
            aria-invalid={error ? true : undefined}
            aria-describedby={described || undefined}
            onChange={(changed) => update(name, changed.target.value)}
            className={inputClass}
          />
          {action}
        </div>
        {options.hint && (
          <span id={`${id}-hint`} className="font-body text-body-md text-muted">
            {options.hint}
          </span>
        )}
        {error && (
          <span id={`${id}-error`} role="alert" className="font-body text-body-md text-error">
            {error}
          </span>
        )}
      </div>
    );
  }

  const tab = (value: Mode, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === value}
      aria-controls="auth-form"
      disabled={pending}
      onClick={() => selectMode(value)}
      className={`min-h-[44px] rounded px-md py-sm font-body text-label-md ${mode === value ? 'border border-muted bg-surface text-ink' : 'text-muted'}`}
    >
      {label}
    </button>
  );

  const passwordType = showPassword ? 'text' : 'password';

  return (
    <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col gap-xl px-base py-2xl">
      <PageHeader
        title={isRegister ? 'Create your account' : 'Sign in'}
        description={isRegister ? 'It takes under a minute.' : 'Sign in to book tickets.'}
      />
      {sessionExpired && !created && (
        <p role="status" className="rounded border border-line bg-surface p-base font-body text-body-md text-ink">
          Your session has expired. Sign in again.
        </p>
      )}
      <section className="rounded border border-line bg-surface p-xl" aria-label="Account access">
        <div role="tablist" aria-label="Authentication mode" className="grid grid-cols-2 gap-xs rounded border border-line bg-paper p-xs">
          {tab('login', 'Sign in')}
          {tab('register', 'Create account')}
        </div>
        <form id="auth-form" className="mt-xl flex flex-col gap-lg" noValidate onSubmit={submit}>
          {created && (
            <p role="status" className="rounded border border-open bg-paper p-base font-body text-body-md text-open">
              Account created. Sign in to continue.
            </p>
          )}
          {formError && (
            <p role="alert" className="rounded border border-error bg-error-surface p-base font-body text-body-md text-on-error-surface">
              {formError}
            </p>
          )}
          {isRegister && field('fullName', 'Full name', { type: 'text', autoComplete: 'name' })}
          {field('email', 'Email address', { type: 'email', autoComplete: 'email' })}
          {field(
            'password',
            'Password',
            {
              type: passwordType,
              autoComplete: isRegister ? 'new-password' : 'current-password',
              hint: isRegister ? '8 to 128 characters' : undefined,
            },
            <button
              type="button"
              aria-pressed={showPassword}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              disabled={pending}
              onClick={() => setShowPassword((visible) => !visible)}
              className="min-h-[44px] rounded border border-muted px-md py-sm font-body text-label-md text-ink"
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>,
          )}
          {isRegister && field('confirm', 'Confirm password', { type: passwordType, autoComplete: 'new-password' })}
          <button
            type="submit"
            disabled={pending}
            className="min-h-[44px] rounded border border-primary bg-primary px-base py-sm font-body text-label-md text-on-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending ? `${isRegister ? 'Creating account' : 'Signing in'}…` : screenName}
          </button>
        </form>
      </section>
    </div>
  );
}
