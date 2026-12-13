import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { AUTH_STORAGE_KEY } from '../lib/auth-storage';
import { server } from '../test/server';
import { renderApp } from '../test/render';

const API = 'http://localhost/api';
const EMAIL = 'claire@example.com';
const PASSWORD = 'correct-password';

const location = () => screen.getByTestId('location').textContent;
const emailInput = () => screen.getByRole('textbox', { name: /email/i });
const passwordInput = () => screen.getByLabelText(/^password$/i);

async function fillRegistration(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/full name/i), 'Claire Shah');
  await fillCredentials(user);
  await user.type(screen.getByLabelText(/confirm password/i), PASSWORD);
}

async function fillCredentials(user: ReturnType<typeof userEvent.setup>) {
  await user.type(emailInput(), EMAIL);
  await user.type(passwordInput(), PASSWORD);
}

describe('login and registration', () => {
  it('asks only for email and password to sign in, and for name and a repeated password to register', async () => {
    const user = userEvent.setup();
    renderApp('/login');

    expect(screen.getByRole('tab', { name: 'Sign in' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Create account' })).toHaveAttribute('aria-selected', 'false');

    expect(screen.queryByLabelText(/full name/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/confirm password/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Create account' }));

    expect(screen.getByRole('tab', { name: 'Create account' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();
    expect(screen.getByLabelText(/full name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument();
  });

  it('shows validation errors beside the fields returned by the server', async () => {
    const user = userEvent.setup();
    server.use(
      http.post(`${API}/auth/login`, () =>
        HttpResponse.json(
          {
            code: 'VALIDATION',
            message: 'Request validation failed',
            fields: [
              { loc: ['body', 'email'], msg: 'Enter a valid email address.' },
              { loc: ['body', 'password'], msg: 'Password must be at least 8 characters.' },
            ],
          },
          { status: 422 },
        ),
      ),
    );
    renderApp('/login');

    await user.type(emailInput(), 'not-an-email');
    await user.type(passwordInput(), 'short');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByText('Password must be at least 8 characters.')).toBeInTheDocument();
  });

  it('locks both fields and submit while a request is pending', async () => {
    const user = userEvent.setup();
    let release: (() => void) | undefined;
    server.use(
      http.post(`${API}/auth/login`, async () => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return HttpResponse.json({
          access_token: 'token',
          token_type: 'bearer',
          expires_in: 3600,
          user: { id: 1, email: EMAIL, role: 'user' },
        });
      }),
    );
    renderApp('/login');
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(emailInput()).toBeDisabled();
      expect(passwordInput()).toBeDisabled();
      expect(screen.getByRole('button', { name: /signing in/i })).toBeDisabled();
    });
    release?.();
    await waitFor(() => expect(location()).toBe('/events'));
  });

  it('creates the account without signing in, then asks the person to sign in', async () => {
    const user = userEvent.setup();
    server.use(
      http.post(`${API}/auth/register`, async ({ request }) => {
        expect(await request.json()).toEqual({ email: EMAIL, password: PASSWORD, full_name: 'Claire Shah' });
        return HttpResponse.json({ id: 8, email: EMAIL, full_name: 'Claire Shah', role: 'user' }, { status: 201 });
      }),
    );
    renderApp('/login?redirect=%2Fmy-bookings');
    await user.click(screen.getByRole('tab', { name: 'Create account' }));
    await fillRegistration(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Account created. Sign in to continue.')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Sign in' })).toHaveAttribute('aria-selected', 'true');
    expect(emailInput()).toHaveValue(EMAIL);
    expect(passwordInput()).toHaveValue('');
    expect(location()).toBe('/login?redirect=%2Fmy-bookings');
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
  });

  it('checks the registration form before sending anything', async () => {
    const user = userEvent.setup();
    let requests = 0;
    server.use(
      http.post(`${API}/auth/register`, () => {
        requests += 1;
        return HttpResponse.json({}, { status: 201 });
      }),
    );
    renderApp('/login');
    await user.click(screen.getByRole('tab', { name: 'Create account' }));
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(screen.getByText('Enter your full name.')).toBeInTheDocument();
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument();
    expect(screen.getByText('Use 8 to 128 characters.')).toBeInTheDocument();

    await user.type(passwordInput(), PASSWORD);
    await user.type(screen.getByLabelText(/confirm password/i), 'something-else');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(screen.getByText('The passwords do not match.')).toBeInTheDocument();
    expect(requests).toBe(0);
  });

  it('shows the duplicate-email message under the email field', async () => {
    const user = userEvent.setup();
    server.use(
      http.post(`${API}/auth/register`, () =>
        HttpResponse.json(
          { code: 'EMAIL_TAKEN', message: 'Email is already registered' },
          { status: 409 },
        ),
      ),
    );
    renderApp('/login');
    await user.click(screen.getByRole('tab', { name: 'Create account' }));
    await fillRegistration(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Email is already registered')).toBeInTheDocument();
    expect(location()).toBe('/login');
  });

  it('shows the wrong-password message without leaving the login screen', async () => {
    const user = userEvent.setup();
    server.use(
      http.post(`${API}/auth/login`, () =>
        HttpResponse.json(
          { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
          { status: 401 },
        ),
      ),
    );
    renderApp('/login');
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Invalid email or password')).toBeInTheDocument();
    expect(location()).toBe('/login');
  });

  it('keeps the typed registration details after a network failure', async () => {
    const user = userEvent.setup();
    server.use(http.post(`${API}/auth/register`, () => HttpResponse.error()));
    renderApp('/login');
    await user.click(screen.getByRole('tab', { name: 'Create account' }));
    await fillRegistration(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText("Can't reach the server. Check your connection and try again.")).toBeInTheDocument();
    expect(emailInput()).toHaveValue(EMAIL);
    expect(passwordInput()).toHaveValue(PASSWORD);
  });
});
