import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { fixedClock } from '../lib/clock';
import { formatDateTime } from '../lib/format';
import { server } from '../test/server';
import { adminAuth, renderApp } from '../test/render';

const API = 'http://localhost/api';
const NOW = '2030-06-01T10:00:00Z'; // 15:45 in the test timezone (Asia/Kathmandu, UTC+05:45)
const authAtTestTime = { ...adminAuth, expiresAt: Date.parse('2031-01-01T00:00:00Z') };
const NETWORK_MESSAGE = "Can't reach the server. Check your connection and try again.";
const location = () => screen.getByTestId('location').textContent;

function event(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    code: 'CON-104',
    name: 'Nadia Reid & Ensemble',
    venue: 'Barbican Hall',
    category: 'concert',
    starts_at: '2030-06-10T16:00:00Z',
    price: '34.00',
    seats_available: 14,
    ...overrides,
  };
}

const second = () =>
  event({ id: 2, code: 'THT-312', name: 'The Glass Menagerie', venue: 'Almeida Theatre', category: 'theatre', starts_at: '2030-06-11T14:00:00Z', price: '0.00', seats_available: 0 });

const errorBody = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) =>
  HttpResponse.json({ code, message, ...extra }, { status });

/** Serves GET /events. Each call returns the next list; the last list repeats. Returns the call counter. */
function serveEvents(...lists: Array<Array<Record<string, unknown>>>) {
  let calls = 0;
  server.use(
    http.get(`${API}/events`, () => {
      const items = lists[Math.min(calls, lists.length - 1)];
      calls += 1;
      return HttpResponse.json({ items });
    }),
  );
  return () => calls;
}

/** Serves one write endpoint and records every request body. */
function serveWrite(method: 'post' | 'put' | 'delete', path: string, respond: () => Response | Promise<Response>) {
  const bodies: unknown[] = [];
  server.use(
    http[method](`${API}${path}`, async ({ request }) => {
      const text = await request.text();
      bodies.push(text === '' ? null : JSON.parse(text));
      return respond();
    }),
  );
  return bodies;
}

function gate() {
  let release: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { opened, release };
}

function renderPage() {
  renderApp('/admin', { auth: authAtTestTime, clock: fixedClock(NOW) });
  return userEvent.setup();
}

const rowOf = (code: string) => screen.getByRole('row', { name: new RegExp(code) });
const liveText = () =>
  screen
    .getAllByRole('status')
    .map((element) => element.textContent)
    .join(' ');

async function openCreateForm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'New event' }));
  return screen.findByRole('dialog', { name: 'New event' });
}

async function openEditForm(user: ReturnType<typeof userEvent.setup>, code = 'CON-104') {
  await user.click(await screen.findByRole('button', { name: `Edit ${code}` }));
  return screen.findByRole('dialog', { name: 'Edit event' });
}

async function openAddSeats(user: ReturnType<typeof userEvent.setup>, code = 'CON-104') {
  await user.click(await screen.findByRole('button', { name: `Add seats to ${code}` }));
  return screen.findByRole('dialog', { name: 'Add seats' });
}

async function openDelete(user: ReturnType<typeof userEvent.setup>, code = 'CON-104') {
  await user.click(await screen.findByRole('button', { name: `Delete ${code}` }));
  return screen.findByRole('dialog', { name: 'Delete event?' });
}

async function type(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, label: string, text: string) {
  const input = within(dialog).getByLabelText(label);
  await user.clear(input);
  if (text !== '') await user.type(input, text);
}

/** Fills every field of the create form with valid values. Override any of them. */
async function fillCreateForm(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, overrides: Record<string, string> = {}) {
  const values = {
    'Event code': 'rock-201',
    Name: 'Rock Night',
    Venue: 'Town Hall',
    Category: 'sports',
    'Date and time': '2030-07-01T19:30',
    'Price (INR)': '34.1',
    Seats: '120',
    ...overrides,
  };
  await type(user, dialog, 'Event code', values['Event code']);
  await type(user, dialog, 'Name', values.Name);
  await type(user, dialog, 'Venue', values.Venue);
  if (values.Category) await user.selectOptions(within(dialog).getByLabelText('Category'), values.Category);
  fireEvent.change(within(dialog).getByLabelText('Date and time'), { target: { value: values['Date and time'] } });
  await type(user, dialog, 'Price (INR)', values['Price (INR)']);
  await type(user, dialog, 'Seats', values.Seats);
}

const submitCreate = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: 'Create event' });
const submitEdit = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: 'Save changes' });

describe('admin: loading the events table', () => {
  it('shows a loading message first, then the events from GET /events with the admin token', async () => {
    let authorization: string | null = null;
    server.use(
      http.get(`${API}/events`, ({ request }) => {
        authorization = request.headers.get('Authorization');
        return HttpResponse.json({ items: [event()] });
      }),
    );
    renderPage();

    expect(screen.getByText('Loading events')).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Events' })).toBeInTheDocument();
    expect(screen.queryByText('Loading events')).not.toBeInTheDocument();
    expect(authorization).toBe('Bearer admin-token');
    expect(document.title).toBe('Admin — Almanac');
  });

  it('shows the code, name, venue, category, local date and time, status, price and seats of each event', async () => {
    serveEvents([event(), second()]);
    renderPage();
    await screen.findByRole('table', { name: 'Events' });
    const row = within(rowOf('CON-104'));

    expect(row.getByText('CON-104')).toBeInTheDocument();
    expect(row.getByText('Nadia Reid & Ensemble')).toBeInTheDocument();
    expect(row.getByText(/Barbican Hall/)).toBeInTheDocument();
    expect(row.getByText(/Concert/)).toBeInTheDocument();
    expect(row.getByText(formatDateTime('2030-06-10T16:00:00Z'))).toBeInTheDocument();
    expect(row.getByText('Open')).toBeInTheDocument();
    expect(row.getByText('₹34.00')).toBeInTheDocument();
    expect(row.getByText('14')).toBeInTheDocument();
  });

  it('shows Free for a zero price and Sold out when no seats are left', async () => {
    serveEvents([event(), second()]);
    renderPage();
    await screen.findByRole('table', { name: 'Events' });
    const row = within(rowOf('THT-312'));

    expect(row.getByText('Free')).toBeInTheDocument();
    expect(row.getByText('Sold out')).toBeInTheDocument();
    expect(row.getByRole('button', { name: 'Add seats to THT-312' })).toBeEnabled();
  });

  it('keeps the order the server sent', async () => {
    serveEvents([second(), event()]);
    renderPage();
    await screen.findByRole('table', { name: 'Events' });

    const codes = screen.getAllByRole('row').slice(1).map((row) => /(THT-312|CON-104)/.exec(row.textContent ?? '')?.[0]);
    expect(codes).toEqual(['THT-312', 'CON-104']);
  });

  it('marks an event that has started and blocks Edit and Add seats, but still allows Delete', async () => {
    serveEvents([event({ id: 3, code: 'OLD-001', name: 'Just began', starts_at: NOW }), event()]);
    renderPage();
    await screen.findByRole('table', { name: 'Events' });
    const row = within(rowOf('OLD-001'));

    expect(row.getByText('Started')).toBeInTheDocument();
    expect(row.getByRole('button', { name: 'Edit OLD-001' })).toBeDisabled();
    expect(row.getByRole('button', { name: 'Add seats to OLD-001' })).toBeDisabled();
    expect(row.getByRole('button', { name: 'Delete OLD-001' })).toBeEnabled();
    expect(within(rowOf('CON-104')).getByRole('button', { name: 'Edit CON-104' })).toBeEnabled();
  });

  it('shows an empty state, and New event still works', async () => {
    serveEvents([]);
    renderPage();

    expect(await screen.findByText('No upcoming events yet.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New event' })).toBeEnabled();
  });

  it('shows the error with a Retry button and recovers when the retry works', async () => {
    let calls = 0;
    server.use(
      http.get(`${API}/events`, () => {
        calls += 1;
        return calls === 1 ? errorBody(500, 'INTERNAL', 'Something went wrong on our side. Try again in a moment.') : HttpResponse.json({ items: [event()] });
      }),
    );
    const user = renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side. Try again in a moment.');
    expect(screen.queryByText('No upcoming events yet.')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('table', { name: 'Events' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the network message when the server cannot be reached', async () => {
    server.use(http.get(`${API}/events`, () => HttpResponse.error()));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(NETWORK_MESSAGE);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('shows the server message when the server says this account is not an admin', async () => {
    server.use(http.get(`${API}/events`, () => errorBody(403, 'FORBIDDEN', 'Admin access required.')));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Admin access required.');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('sends the person to /login, remembering /admin, when the server rejects the token', async () => {
    server.use(http.get(`${API}/events`, () => errorBody(401, 'UNAUTHENTICATED', 'Sign in again.')));
    renderPage();

    await waitFor(() => expect(location()).toBe('/login?redirect=%2Fadmin'));
    expect(screen.getByText('Your session has expired. Sign in again.')).toBeInTheDocument();
  });
});

describe('admin: creating an event', () => {
  it('opens an empty form with every field, Seats included', async () => {
    serveEvents([event()]);
    const user = renderPage();
    const dialog = await openCreateForm(user);

    for (const label of ['Event code', 'Name', 'Venue', 'Category', 'Date and time', 'Price (INR)', 'Seats']) {
      expect(within(dialog).getByLabelText(label)).toBeInTheDocument();
    }
    const categories = within(within(dialog).getByLabelText('Category')).getAllByRole('option').map((option) => option.textContent);
    expect(categories).toEqual(expect.arrayContaining(['Concert', 'Conference', 'Sports', 'Theatre']));
    expect(within(dialog).getByLabelText('Date and time')).toHaveAttribute('type', 'datetime-local');
  });

  it('posts the trimmed values, the start time in UTC and a two-place price, then refreshes the table and says so', async () => {
    const created = event({ id: 9, code: 'ROCK-201', name: 'Rock Night', venue: 'Town Hall', category: 'sports', starts_at: '2030-07-01T13:45:00Z', price: '34.10', seats_available: 120 });
    const requests = serveEvents([event()], [event(), created]);
    const bodies = serveWrite('post', '/events', () => HttpResponse.json(created, { status: 201 }));
    const user = renderPage();
    const dialog = await openCreateForm(user);

    await fillCreateForm(user, dialog, { 'Event code': '  rock-201  ', Name: '  Rock Night ', Venue: ' Town Hall ' });
    await user.click(submitCreate(dialog));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New event' })).not.toBeInTheDocument());
    expect(bodies).toHaveLength(1);
    const body = bodies[0] as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['category', 'code', 'name', 'price', 'seats_available', 'starts_at', 'venue']);
    expect(body).toMatchObject({ code: 'rock-201', name: 'Rock Night', venue: 'Town Hall', category: 'sports', price: '34.10', seats_available: 120 });
    expect(Date.parse(body.starts_at as string)).toBe(Date.parse('2030-07-01T13:45:00Z')); // 19:30 local, UTC+05:45
    expect(body.starts_at).toMatch(/(Z|[+-]\d{2}:\d{2})$/); // the API rejects a time without a timezone
    expect(await screen.findByRole('row', { name: /ROCK-201/ })).toBeInTheDocument();
    expect(requests()).toBe(2);
    expect(liveText()).toContain('Event ROCK-201 created.');
  });

  it('accepts free events and zero seats', async () => {
    serveEvents([event()]);
    const bodies = serveWrite('post', '/events', () => HttpResponse.json(event({ id: 9, code: 'FREE-1', price: '0.00', seats_available: 0 }), { status: 201 }));
    const user = renderPage();
    const dialog = await openCreateForm(user);

    await fillCreateForm(user, dialog, { 'Event code': 'free-1', 'Price (INR)': '0', Seats: '0' });
    await user.click(submitCreate(dialog));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ price: '0.00', seats_available: 0 });
  });

  it('shows what is missing under each field, sends nothing, and moves focus to the first problem', async () => {
    serveEvents([event()]);
    const bodies = serveWrite('post', '/events', () => HttpResponse.json(event(), { status: 201 }));
    const user = renderPage();
    const dialog = await openCreateForm(user);

    await user.click(submitCreate(dialog));

    const expected: Record<string, string> = {
      'Event code': 'Enter an event code.',
      Name: 'Enter a name.',
      Venue: 'Enter a venue.',
      Category: 'Choose a category.',
      'Date and time': 'Choose a date and time.',
      'Price (INR)': 'Enter a price.',
      Seats: 'Enter the number of seats.',
    };
    for (const [label, message] of Object.entries(expected)) {
      const field = within(dialog).getByLabelText(label);
      expect(field).toHaveAccessibleDescription(message);
      expect(field).toBeInvalid();
    }
    expect(within(dialog).getByLabelText('Event code')).toHaveFocus();
    expect(bodies).toHaveLength(0);
  });

  it.each([
    ['Event code', 'ab', 'Use 3 to 20 letters, digits or hyphens.'],
    ['Event code', 'has space', 'Use 3 to 20 letters, digits or hyphens.'],
    ['Event code', 'A'.repeat(21), 'Use 3 to 20 letters, digits or hyphens.'],
    ['Event code', 'ÄÖÜ-1', 'Use 3 to 20 letters, digits or hyphens.'],
    ['Name', 'x'.repeat(121), 'Use 120 characters or fewer.'],
    ['Venue', 'x'.repeat(121), 'Use 120 characters or fewer.'],
    ['Name', '   ', 'Enter a name.'],
    ['Price (INR)', '34.123', 'Use a price like 34.00, with up to 2 decimal places.'],
    ['Price (INR)', '-5', 'Use a price like 34.00, with up to 2 decimal places.'],
    ['Price (INR)', '1e3', 'Use a price like 34.00, with up to 2 decimal places.'],
    ['Price (INR)', '12345678', 'Use a price like 34.00, with up to 2 decimal places.'],
    ['Seats', '1.5', 'Use a whole number from 0 to 100,000.'],
    ['Seats', '-1', 'Use a whole number from 0 to 100,000.'],
    ['Seats', '100001', 'Use a whole number from 0 to 100,000.'],
    ['Seats', 'many', 'Use a whole number from 0 to 100,000.'],
  ])('rejects %s = %j under that field only, and sends nothing', async (label, value, message) => {
    serveEvents([event()]);
    const bodies = serveWrite('post', '/events', () => HttpResponse.json(event(), { status: 201 }));
    const user = renderPage();
    const dialog = await openCreateForm(user);

    await fillCreateForm(user, dialog, { [label]: value });
    await user.click(submitCreate(dialog));

    expect(within(dialog).getByLabelText(label)).toHaveAccessibleDescription(message);
    for (const other of ['Event code', 'Name', 'Venue', 'Date and time', 'Price (INR)', 'Seats'].filter((name) => name !== label)) {
      expect(within(dialog).getByLabelText(other)).toBeValid();
    }
    expect(bodies).toHaveLength(0);
  });

  it('accepts a start time one minute after now and rejects one equal to now or earlier, as a started event is never bookable', async () => {
    serveEvents([event()]);
    const bodies = serveWrite('post', '/events', () => HttpResponse.json(event({ id: 9 }), { status: 201 }));
    const user = renderPage();
    const dialog = await openCreateForm(user);

    await fillCreateForm(user, dialog, { 'Date and time': '2030-06-01T15:45' }); // exactly now
    await user.click(submitCreate(dialog));
    expect(within(dialog).getByLabelText('Date and time')).toHaveAccessibleDescription('Choose a time in the future.');

    fireEvent.change(within(dialog).getByLabelText('Date and time'), { target: { value: '2030-05-31T10:00' } });
    await user.click(submitCreate(dialog));
    expect(within(dialog).getByLabelText('Date and time')).toHaveAccessibleDescription('Choose a time in the future.');
    expect(bodies).toHaveLength(0);

    fireEvent.change(within(dialog).getByLabelText('Date and time'), { target: { value: '2030-06-01T15:46' } });
    await user.click(submitCreate(dialog));
    await waitFor(() => expect(bodies).toHaveLength(1));
  });

  it('clears a field error as soon as that field is edited', async () => {
    serveEvents([event()]);
    const user = renderPage();
    const dialog = await openCreateForm(user);
    await user.click(submitCreate(dialog));
    expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription('Enter a name.');

    await user.type(within(dialog).getByLabelText('Name'), 'R');

    expect(within(dialog).getByLabelText('Name')).toBeValid();
    expect(within(dialog).getByLabelText('Venue')).toHaveAccessibleDescription('Enter a venue.');
  });

  it('shows a taken code under the code field, keeps everything typed, and lets the person fix it and resubmit', async () => {
    serveEvents([event()]);
    let calls = 0;
    const bodies = serveWrite('post', '/events', () => {
      calls += 1;
      return calls === 1
        ? errorBody(409, 'EVENT_CODE_TAKEN', 'Code ROCK-201 is already assigned. Enter a different code.')
        : HttpResponse.json(event({ id: 9, code: 'ROCK-202' }), { status: 201 });
    });
    const user = renderPage();
    const dialog = await openCreateForm(user);
    await fillCreateForm(user, dialog);

    await user.click(submitCreate(dialog));

    const code = within(dialog).getByLabelText('Event code');
    await waitFor(() => expect(code).toHaveAccessibleDescription('Code ROCK-201 is already assigned. Enter a different code.'));
    expect(code).toHaveFocus();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument(); // the message belongs to the field, not a banner
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Rock Night');
    expect(within(dialog).getByLabelText('Price (INR)')).toHaveValue('34.1');
    expect(within(dialog).getByLabelText('Seats')).toHaveValue('120');
    expect(submitCreate(dialog)).toBeEnabled();

    await type(user, dialog, 'Event code', 'rock-202');
    await user.click(submitCreate(dialog));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New event' })).not.toBeInTheDocument());
    expect(bodies).toHaveLength(2);
  });

  it('puts each server validation message under the field it names and shows the rest in a banner', async () => {
    serveEvents([event()]);
    serveWrite('post', '/events', () =>
      errorBody(422, 'VALIDATION', 'The request is invalid.', {
        fields: [
          { loc: ['body', 'code'], msg: 'Code must be 3 to 20 letters, digits, or hyphens' },
          { loc: ['body', 'price'], msg: 'Price must have up to 7 whole digits and 2 decimal places' },
          { loc: ['body', 'starts_at'], msg: 'Start time must be in the future' },
          { loc: ['body', 'seats_available'], msg: 'Input should be less than or equal to 100000' },
          { loc: ['body', 'surprise'], msg: 'Unexpected field' },
        ],
      }),
    );
    const user = renderPage();
    const dialog = await openCreateForm(user);
    await fillCreateForm(user, dialog);

    await user.click(submitCreate(dialog));

    await waitFor(() => expect(within(dialog).getByLabelText('Event code')).toHaveAccessibleDescription('Code must be 3 to 20 letters, digits, or hyphens'));
    expect(within(dialog).getByLabelText('Price (INR)')).toHaveAccessibleDescription('Price must have up to 7 whole digits and 2 decimal places');
    expect(within(dialog).getByLabelText('Date and time')).toHaveAccessibleDescription('Start time must be in the future');
    expect(within(dialog).getByLabelText('Seats')).toHaveAccessibleDescription('Input should be less than or equal to 100000');
    expect(within(dialog).getByLabelText('Name')).toBeValid();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('The request is invalid.');
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Rock Night');
  });

  it('locks the form while the request is pending, sends one request on a double click and ignores Escape', async () => {
    serveEvents([event()]);
    const hold = gate();
    const bodies = serveWrite('post', '/events', async () => {
      await hold.opened;
      return HttpResponse.json(event({ id: 9 }), { status: 201 });
    });
    const user = renderPage();
    const dialog = await openCreateForm(user);
    await fillCreateForm(user, dialog);

    await user.dblClick(submitCreate(dialog));

    const working = await within(dialog).findByRole('button', { name: 'Saving…' });
    expect(working).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeDisabled();
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(screen.getByRole('dialog', { name: 'New event' })).toBeInTheDocument();

    hold.release();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New event' })).not.toBeInTheDocument());
    expect(bodies).toHaveLength(1);
  });

  it('keeps everything typed when the network fails, shows the message, and works on the next try', async () => {
    serveEvents([event()]);
    let calls = 0;
    const bodies: unknown[] = [];
    server.use(
      http.post(`${API}/events`, async ({ request }) => {
        bodies.push(await request.json());
        calls += 1;
        return calls === 1 ? HttpResponse.error() : HttpResponse.json(event({ id: 9, code: 'ROCK-201' }), { status: 201 });
      }),
    );
    const user = renderPage();
    const dialog = await openCreateForm(user);
    await fillCreateForm(user, dialog);

    await user.click(submitCreate(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(NETWORK_MESSAGE);
    expect(submitCreate(dialog)).toBeEnabled();
    expect(within(dialog).getByLabelText('Event code')).toHaveValue('rock-201');
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Rock Night');
    expect(within(dialog).getByLabelText('Venue')).toHaveValue('Town Hall');
    expect(within(dialog).getByLabelText('Category')).toHaveValue('sports');
    expect(within(dialog).getByLabelText('Date and time')).toHaveValue('2030-07-01T19:30');
    expect(within(dialog).getByLabelText('Price (INR)')).toHaveValue('34.1');
    expect(within(dialog).getByLabelText('Seats')).toHaveValue('120');

    await user.click(submitCreate(dialog));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New event' })).not.toBeInTheDocument());
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
  });

  it.each([
    [403, 'FORBIDDEN', 'Admin access required.'],
    [500, 'INTERNAL', 'Something went wrong on our side. Try again in a moment.'],
    [503, 'SERVICE_UNAVAILABLE', 'The service is unavailable. Try again shortly.'],
    [418, 'SOMETHING_NEW', 'A message from a code this screen has never seen.'],
  ])('shows the %i %s message in the form and keeps what was typed', async (status, code, message) => {
    serveEvents([event()]);
    serveWrite('post', '/events', () => errorBody(status, code, message));
    const user = renderPage();
    const dialog = await openCreateForm(user);
    await fillCreateForm(user, dialog);

    await user.click(submitCreate(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Rock Night');
    expect(submitCreate(dialog)).toBeEnabled();
  });

  it('shows the generic message when the server answers with something that is not JSON', async () => {
    serveEvents([event()]);
    serveWrite('post', '/events', () => new HttpResponse('<html>Bad gateway</html>', { status: 502 }));
    const user = renderPage();
    const dialog = await openCreateForm(user);
    await fillCreateForm(user, dialog);

    await user.click(submitCreate(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Something went wrong on our side. Try again in a moment.');
  });

  it('sends the person to /login when the session ends during a save', async () => {
    serveEvents([event()]);
    serveWrite('post', '/events', () => errorBody(401, 'UNAUTHENTICATED', 'Sign in again.'));
    const user = renderPage();
    const dialog = await openCreateForm(user);
    await fillCreateForm(user, dialog);

    await user.click(submitCreate(dialog));

    await waitFor(() => expect(location()).toBe('/login?redirect=%2Fadmin'));
  });

  it('closes with Cancel without sending anything and gives focus back to New event', async () => {
    serveEvents([event()]);
    const bodies = serveWrite('post', '/events', () => HttpResponse.json(event(), { status: 201 }));
    const user = renderPage();
    const dialog = await openCreateForm(user);
    await type(user, dialog, 'Name', 'Half typed');

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New event' })).not.toBeInTheDocument());
    expect(bodies).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'New event' })).toHaveFocus();
  });

  it('opens a fresh empty form after a cancelled one', async () => {
    serveEvents([event()]);
    const user = renderPage();
    let dialog = await openCreateForm(user);
    await type(user, dialog, 'Name', 'Half typed');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New event' })).not.toBeInTheDocument());

    dialog = await openCreateForm(user);

    expect(within(dialog).getByLabelText('Name')).toHaveValue('');
  });
});

describe('admin: editing an event', () => {
  it('opens with the current values, in local time, and without a Seats field', async () => {
    serveEvents([event()]);
    const user = renderPage();
    const dialog = await openEditForm(user);

    expect(within(dialog).getByLabelText('Event code')).toHaveValue('CON-104');
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Nadia Reid & Ensemble');
    expect(within(dialog).getByLabelText('Venue')).toHaveValue('Barbican Hall');
    expect(within(dialog).getByLabelText('Category')).toHaveValue('concert');
    expect(within(dialog).getByLabelText('Date and time')).toHaveValue('2030-06-10T21:45'); // 16:00Z in UTC+05:45
    expect(within(dialog).getByLabelText('Price (INR)')).toHaveValue('34.00');
    expect(within(dialog).queryByLabelText('Seats')).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/seats/i)).not.toBeInTheDocument();
  });

  it('puts the full set of fields, without seats, to PUT /events/{id}, then refreshes the table', async () => {
    const updated = event({ name: 'Nadia Reid Live', price: '40.00' });
    const requests = serveEvents([event()], [updated]);
    const bodies = serveWrite('put', '/events/1', () => HttpResponse.json(updated));
    const user = renderPage();
    const dialog = await openEditForm(user);

    await type(user, dialog, 'Name', 'Nadia Reid Live');
    await type(user, dialog, 'Price (INR)', '40');
    await user.click(submitEdit(dialog));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit event' })).not.toBeInTheDocument());
    expect(bodies).toHaveLength(1);
    const body = bodies[0] as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['category', 'code', 'name', 'price', 'starts_at', 'venue']);
    expect(body).toMatchObject({ code: 'CON-104', name: 'Nadia Reid Live', venue: 'Barbican Hall', category: 'concert', price: '40.00' });
    expect(Date.parse(body.starts_at as string)).toBe(Date.parse('2030-06-10T16:00:00Z'));
    expect(body.starts_at).toMatch(/(Z|[+-]\d{2}:\d{2})$/);
    expect(await screen.findByText('Nadia Reid Live')).toBeInTheDocument();
    expect(requests()).toBe(2);
    expect(liveText()).toContain('Event CON-104 updated.');
  });

  it('validates on edit too, and sends nothing', async () => {
    serveEvents([event()]);
    const bodies = serveWrite('put', '/events/1', () => HttpResponse.json(event()));
    const user = renderPage();
    const dialog = await openEditForm(user);

    await type(user, dialog, 'Venue', '');
    await user.click(submitEdit(dialog));

    expect(within(dialog).getByLabelText('Venue')).toHaveAccessibleDescription('Enter a venue.');
    expect(bodies).toHaveLength(0);
  });

  it('shows a taken code under the code field and keeps the dialog open', async () => {
    serveEvents([event(), second()]);
    serveWrite('put', '/events/1', () => errorBody(409, 'EVENT_CODE_TAKEN', 'Code THT-312 is already assigned. Enter a different code.'));
    const user = renderPage();
    const dialog = await openEditForm(user);

    await type(user, dialog, 'Event code', 'THT-312');
    await user.click(submitEdit(dialog));

    await waitFor(() => expect(within(dialog).getByLabelText('Event code')).toHaveAccessibleDescription('Code THT-312 is already assigned. Enter a different code.'));
    expect(within(dialog).getByLabelText('Event code')).toHaveValue('THT-312');
  });

  it.each([
    ['EVENT_STARTED', 409, 'This event has already started.'],
    ['NOT_FOUND', 404, 'That event no longer exists.'],
  ])('closes the form, shows the %s message on the page and refreshes the table', async (code, status, message) => {
    const requests = serveEvents([event()], []);
    serveWrite('put', '/events/1', () => errorBody(status, code, message));
    const user = renderPage();
    const dialog = await openEditForm(user);

    await user.click(submitEdit(dialog));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit event' })).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    await waitFor(() => expect(requests()).toBe(2));
    expect(await screen.findByText('No upcoming events yet.')).toBeInTheDocument();
  });

  it('keeps what was typed when the network fails', async () => {
    serveEvents([event()]);
    serveWrite('put', '/events/1', () => HttpResponse.error());
    const user = renderPage();
    const dialog = await openEditForm(user);

    await type(user, dialog, 'Name', 'Changed name');
    await user.click(submitEdit(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(NETWORK_MESSAGE);
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Changed name');
    expect(submitEdit(dialog)).toBeEnabled();
  });

  it('locks the form while saving and sends one request on a double click', async () => {
    serveEvents([event()]);
    const hold = gate();
    const bodies = serveWrite('put', '/events/1', async () => {
      await hold.opened;
      return HttpResponse.json(event());
    });
    const user = renderPage();
    const dialog = await openEditForm(user);

    await user.dblClick(submitEdit(dialog));

    expect(await within(dialog).findByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    hold.release();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit event' })).not.toBeInTheDocument());
    expect(bodies).toHaveLength(1);
  });

  it('shows the server message under the field for a 422 and the banner for the rest', async () => {
    serveEvents([event()]);
    serveWrite('put', '/events/1', () =>
      errorBody(422, 'VALIDATION', 'The request is invalid.', { fields: [{ loc: ['body', 'name'], msg: 'Text must be 1 to 120 characters without NUL characters' }] }),
    );
    const user = renderPage();
    const dialog = await openEditForm(user);

    await user.click(submitEdit(dialog));

    await waitFor(() => expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription('Text must be 1 to 120 characters without NUL characters'));
  });
});

describe('admin: adding seats', () => {
  it('shows the event and its current seats, and asks for a number', async () => {
    serveEvents([event()]);
    const user = renderPage();
    const dialog = await openAddSeats(user);

    expect(within(dialog).getByText(/CON-104/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Nadia Reid & Ensemble/)).toBeInTheDocument();
    expect(within(dialog).getByText('14 seats available now')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Seats to add')).toHaveValue('');
  });

  it('posts the number to the add-seats endpoint, then shows the new total and refreshes the table', async () => {
    const requests = serveEvents([event()], [event({ seats_available: 64 })]);
    const bodies = serveWrite('post', '/events/1/add-seats', () => HttpResponse.json(event({ seats_available: 64 })));
    const user = renderPage();
    const dialog = await openAddSeats(user);

    await type(user, dialog, 'Seats to add', '50');
    await user.click(within(dialog).getByRole('button', { name: 'Add seats' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add seats' })).not.toBeInTheDocument());
    expect(bodies).toEqual([{ seats: 50 }]);
    expect(liveText()).toContain('Added 50 seats to CON-104. 64 seats available.');
    await waitFor(() => expect(within(rowOf('CON-104')).getByText('64')).toBeInTheDocument());
    expect(requests()).toBe(2);
  });

  it('uses the singular for one seat', async () => {
    serveEvents([event({ seats_available: 0 })]);
    serveWrite('post', '/events/1/add-seats', () => HttpResponse.json(event({ seats_available: 1 })));
    const user = renderPage();
    const dialog = await openAddSeats(user);

    await type(user, dialog, 'Seats to add', '1');
    await user.click(within(dialog).getByRole('button', { name: 'Add seats' }));

    await waitFor(() => expect(liveText()).toContain('Added 1 seat to CON-104. 1 seat available.'));
  });

  it.each([
    ['', 'Enter how many seats to add.'],
    ['0', 'Use a whole number from 1 to 100,000.'],
    ['-5', 'Use a whole number from 1 to 100,000.'],
    ['1.5', 'Use a whole number from 1 to 100,000.'],
    ['abc', 'Use a whole number from 1 to 100,000.'],
    ['100001', 'Use a whole number from 1 to 100,000.'],
  ])('rejects %j under the field and sends nothing', async (value, message) => {
    serveEvents([event()]);
    const bodies = serveWrite('post', '/events/1/add-seats', () => HttpResponse.json(event()));
    const user = renderPage();
    const dialog = await openAddSeats(user);

    await type(user, dialog, 'Seats to add', value);
    await user.click(within(dialog).getByRole('button', { name: 'Add seats' }));

    expect(within(dialog).getByLabelText('Seats to add')).toHaveAccessibleDescription(message);
    expect(within(dialog).getByLabelText('Seats to add')).toHaveFocus();
    expect(bodies).toHaveLength(0);
  });

  it('accepts the largest allowed number', async () => {
    serveEvents([event()]);
    const bodies = serveWrite('post', '/events/1/add-seats', () => HttpResponse.json(event({ seats_available: 100_014 })));
    const user = renderPage();
    const dialog = await openAddSeats(user);

    await type(user, dialog, 'Seats to add', '100000');
    await user.click(within(dialog).getByRole('button', { name: 'Add seats' }));

    await waitFor(() => expect(bodies).toEqual([{ seats: 100_000 }]));
  });

  it('shows a server validation message under the field', async () => {
    serveEvents([event()]);
    serveWrite('post', '/events/1/add-seats', () =>
      errorBody(422, 'VALIDATION', 'The request is invalid.', { fields: [{ loc: ['body', 'seats'], msg: 'Input should be less than or equal to 100000' }] }),
    );
    const user = renderPage();
    const dialog = await openAddSeats(user);

    await type(user, dialog, 'Seats to add', '5');
    await user.click(within(dialog).getByRole('button', { name: 'Add seats' }));

    await waitFor(() => expect(within(dialog).getByLabelText('Seats to add')).toHaveAccessibleDescription('Input should be less than or equal to 100000'));
    expect(within(dialog).getByLabelText('Seats to add')).toHaveValue('5');
  });

  it.each([
    ['EVENT_STARTED', 409, 'This event has already started.'],
    ['NOT_FOUND', 404, 'That event no longer exists.'],
  ])('closes the dialog, shows the %s message on the page and refreshes the table', async (code, status, message) => {
    const requests = serveEvents([event()], []);
    serveWrite('post', '/events/1/add-seats', () => errorBody(status, code, message));
    const user = renderPage();
    const dialog = await openAddSeats(user);

    await type(user, dialog, 'Seats to add', '5');
    await user.click(within(dialog).getByRole('button', { name: 'Add seats' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add seats' })).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    await waitFor(() => expect(requests()).toBe(2));
  });

  it.each([
    [403, 'FORBIDDEN', 'Admin access required.'],
    [500, 'INTERNAL', 'Something went wrong on our side. Try again in a moment.'],
    [503, 'SERVICE_UNAVAILABLE', 'The service is unavailable. Try again shortly.'],
  ])('shows the %i %s message in the dialog and keeps the number', async (status, code, message) => {
    serveEvents([event()]);
    serveWrite('post', '/events/1/add-seats', () => errorBody(status, code, message));
    const user = renderPage();
    const dialog = await openAddSeats(user);

    await type(user, dialog, 'Seats to add', '5');
    await user.click(within(dialog).getByRole('button', { name: 'Add seats' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(within(dialog).getByLabelText('Seats to add')).toHaveValue('5');
  });

  it('says it could not confirm the seats were added when the network fails, because retrying could add them twice', async () => {
    serveEvents([event()]);
    serveWrite('post', '/events/1/add-seats', () => HttpResponse.error());
    const user = renderPage();
    const dialog = await openAddSeats(user);

    await type(user, dialog, 'Seats to add', '5');
    await user.click(within(dialog).getByRole('button', { name: 'Add seats' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent("We couldn't confirm the seats were added. Check the seat count in the table before trying again.");
    expect(within(dialog).getByLabelText('Seats to add')).toHaveValue('5');
    expect(within(dialog).getByRole('button', { name: 'Add seats' })).toBeEnabled();
  });

  it('locks the dialog while pending and sends one request on a double click', async () => {
    serveEvents([event()]);
    const hold = gate();
    const bodies = serveWrite('post', '/events/1/add-seats', async () => {
      await hold.opened;
      return HttpResponse.json(event({ seats_available: 19 }));
    });
    const user = renderPage();
    const dialog = await openAddSeats(user);
    await type(user, dialog, 'Seats to add', '5');

    await user.dblClick(within(dialog).getByRole('button', { name: 'Add seats' }));

    expect(await within(dialog).findByRole('button', { name: 'Adding…' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(screen.getByRole('dialog', { name: 'Add seats' })).toBeInTheDocument();
    hold.release();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add seats' })).not.toBeInTheDocument());
    expect(bodies).toHaveLength(1);
  });

  it('sends the person to /login when the session ends', async () => {
    serveEvents([event()]);
    serveWrite('post', '/events/1/add-seats', () => errorBody(401, 'UNAUTHENTICATED', 'Sign in again.'));
    const user = renderPage();
    const dialog = await openAddSeats(user);

    await type(user, dialog, 'Seats to add', '5');
    await user.click(within(dialog).getByRole('button', { name: 'Add seats' }));

    await waitFor(() => expect(location()).toBe('/login?redirect=%2Fadmin'));
  });
});

describe('admin: deleting an event', () => {
  it('asks first, naming the event, and sends nothing when the person chooses Keep event', async () => {
    serveEvents([event()]);
    const bodies = serveWrite('delete', '/events/1', () => new HttpResponse(null, { status: 204 }));
    const user = renderPage();
    const dialog = await openDelete(user);

    expect(within(dialog).getByText(/CON-104/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Nadia Reid & Ensemble/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Keep event' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete event?' })).not.toBeInTheDocument());
    expect(bodies).toHaveLength(0);
    expect(screen.getByRole('row', { name: /CON-104/ })).toBeInTheDocument();
  });

  it('deletes the event, refreshes the table and says so', async () => {
    const requests = serveEvents([event(), second()], [second()]);
    const bodies = serveWrite('delete', '/events/1', () => new HttpResponse(null, { status: 204 }));
    const user = renderPage();
    const dialog = await openDelete(user);

    await user.click(within(dialog).getByRole('button', { name: 'Delete event' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete event?' })).not.toBeInTheDocument());
    expect(bodies).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole('row', { name: /CON-104/ })).not.toBeInTheDocument());
    expect(screen.getByRole('row', { name: /THT-312/ })).toBeInTheDocument();
    expect(requests()).toBe(2);
    expect(liveText()).toContain('Event CON-104 deleted.');
  });

  it('says clearly that an event with bookings cannot be deleted, keeps it in the table and stops offering the delete', async () => {
    const requests = serveEvents([event()]);
    serveWrite('delete', '/events/1', () => errorBody(409, 'HAS_BOOKINGS', 'Event has bookings and cannot be deleted.'));
    const user = renderPage();
    const dialog = await openDelete(user);

    await user.click(within(dialog).getByRole('button', { name: 'Delete event' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent("This event has bookings, so it can't be deleted.");
    expect(within(dialog).getByRole('button', { name: 'Delete event' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Keep event' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete event?' })).not.toBeInTheDocument());
    expect(screen.getByRole('row', { name: /CON-104/ })).toBeInTheDocument();
    expect(requests()).toBe(1);
    expect(liveText()).not.toContain('deleted');
  });

  it('treats an event that is already gone as done: closes, tells the person and refreshes', async () => {
    const requests = serveEvents([event()], []);
    serveWrite('delete', '/events/1', () => errorBody(404, 'NOT_FOUND', 'That event no longer exists.'));
    const user = renderPage();
    const dialog = await openDelete(user);

    await user.click(within(dialog).getByRole('button', { name: 'Delete event' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete event?' })).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent('That event no longer exists.');
    await waitFor(() => expect(requests()).toBe(2));
  });

  it.each([
    [403, 'FORBIDDEN', 'Admin access required.'],
    [500, 'INTERNAL', 'Something went wrong on our side. Try again in a moment.'],
    [503, 'SERVICE_UNAVAILABLE', 'The service is unavailable. Try again shortly.'],
  ])('keeps the dialog open with the %i %s message so the person can try again', async (status, code, message) => {
    serveEvents([event()]);
    serveWrite('delete', '/events/1', () => errorBody(status, code, message));
    const user = renderPage();
    const dialog = await openDelete(user);

    await user.click(within(dialog).getByRole('button', { name: 'Delete event' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(within(dialog).getByRole('button', { name: 'Delete event' })).toBeEnabled();
  });

  it('shows the network message and allows another try', async () => {
    serveEvents([event()]);
    serveWrite('delete', '/events/1', () => HttpResponse.error());
    const user = renderPage();
    const dialog = await openDelete(user);

    await user.click(within(dialog).getByRole('button', { name: 'Delete event' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(NETWORK_MESSAGE);
    expect(within(dialog).getByRole('button', { name: 'Delete event' })).toBeEnabled();
  });

  it('locks the dialog while pending and sends one request on a double click', async () => {
    serveEvents([event()]);
    const hold = gate();
    const bodies = serveWrite('delete', '/events/1', async () => {
      await hold.opened;
      return new HttpResponse(null, { status: 204 });
    });
    const user = renderPage();
    const dialog = await openDelete(user);

    await user.dblClick(within(dialog).getByRole('button', { name: 'Delete event' }));

    expect(await within(dialog).findByRole('button', { name: 'Deleting…' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Keep event' })).toBeDisabled();
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(screen.getByRole('dialog', { name: 'Delete event?' })).toBeInTheDocument();
    hold.release();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete event?' })).not.toBeInTheDocument());
    expect(bodies).toHaveLength(1);
  });

  it('sends the person to /login when the session ends', async () => {
    serveEvents([event()]);
    serveWrite('delete', '/events/1', () => errorBody(401, 'UNAUTHENTICATED', 'Sign in again.'));
    const user = renderPage();
    const dialog = await openDelete(user);

    await user.click(within(dialog).getByRole('button', { name: 'Delete event' }));

    await waitFor(() => expect(location()).toBe('/login?redirect=%2Fadmin'));
  });
});

describe('admin: messages after an action', () => {
  it('clears the last success message when the person starts another action', async () => {
    serveEvents([event(), second()]);
    serveWrite('delete', '/events/1', () => new HttpResponse(null, { status: 204 }));
    const user = renderPage();
    const dialog = await openDelete(user);
    await user.click(within(dialog).getByRole('button', { name: 'Delete event' }));
    await waitFor(() => expect(liveText()).toContain('Event CON-104 deleted.'));

    await user.click(screen.getByRole('button', { name: 'New event' }));

    expect(liveText()).not.toContain('Event CON-104 deleted.');
  });
});
