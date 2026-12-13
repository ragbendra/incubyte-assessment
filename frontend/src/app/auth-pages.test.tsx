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

async function fillCredentials(user: ReturnType<typeof userEvent.setup>) {
  await user.type(emailInput(), EMAIL);
  await user.type(passwordInput(), PASSWORD);
}

describe('login and registration', () => {
  it('shows sign-in and registration tabs, without a full-name field', async () => {
    const user = userEvent.setup();
    renderApp('/login');

    expect(screen.getByRole('tab', { name: 'Sign in' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Create account' })).toHaveAttribute('aria-selected', 'false');

    await user.click(screen.getByRole('tab', { name: 'Create account' }));

    expect(screen.getByRole('tab', { name: 'Create account' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/full name|name/i)).not.toBeInTheDocument();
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

  it('registers, signs in automatically, and returns to the requested internal page', async () => {
    const user = userEvent.setup();
    let registered = false;
    server.use(
      http.post(`${API}/auth/register`, async ({ request }) => {
        expect(await request.json()).toEqual({ email: EMAIL, password: PASSWORD });
        registered = true;
        return HttpResponse.json({ id: 8, email: EMAIL, role: 'user' }, { status: 201 });
      }),
      http.post(`${API}/auth/login`, async ({ request }) => {
        expect(registered).toBe(true);
        expect(await request.json()).toEqual({ email: EMAIL, password: PASSWORD });
        return HttpResponse.json({
          access_token: 'new-token',
          token_type: 'bearer',
          expires_in: 3600,
          user: { id: 8, email: EMAIL, role: 'user' },
        });
      }),
    );
    renderApp('/login?redirect=%2Fmy-bookings');
    await user.click(screen.getByRole('tab', { name: 'Create account' }));
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => expect(location()).toBe('/my-bookings'));
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toContain('new-token');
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
    await fillCredentials(user);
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
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText("Can't reach the server. Check your connection and try again.")).toBeInTheDocument();
    expect(emailInput()).toHaveValue(EMAIL);
    expect(passwordInput()).toHaveValue(PASSWORD);
  });
});
