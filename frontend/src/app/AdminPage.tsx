import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Dialog } from '../components/Dialog';
import { ApiError } from '../lib/api';
import { useApi } from '../lib/api-context';
import { MAX_SEATS, validateSeatsToAdd } from '../lib/admin-form';
import { useClock } from '../lib/clock';
import { CURRENCY_CODE } from '../lib/config';
import { useDocumentTitle } from '../lib/document-title';
import { hasStarted } from '../lib/events';
import { formatDateTime, formatMoney } from '../lib/format';
import type { Event } from '../lib/types';
import { EventFormDialog, Field, alertClass, inputClass, primaryButton, secondaryButton, serverFieldErrors } from './EventFormDialog';
import { PageHeader } from './PageHeader';
import { Page } from './pages';

const NETWORK_MESSAGE = "Can't reach the server. Check your connection and try again.";
const SEATS_UNCERTAIN = "We couldn't confirm the seats were added. Check the seat count in the table before trying again.";
const HAS_BOOKINGS_MESSAGE = "This event has bookings, so it can't be deleted.";
/** The server says this event can no longer be changed, or is gone. The list behind is out of date. */
const STALE_CODES = new Set(['EVENT_STARTED', 'NOT_FOUND']);

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

type Dialogs = { kind: 'create' } | { kind: 'edit' | 'seats' | 'delete'; event: Event } | null;

export function AdminPage() {
  useDocumentTitle('Admin');
  const api = useApi();
  const clock = useClock();
  const [items, setItems] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [notice, setNotice] = useState(''); // announced politely until the next action
  const [problem, setProblem] = useState(''); // announced as an alert until the next action
  const latestRequest = useRef(0);
  const [, setTick] = useState(0);

  // `silent` refreshes the list in place, with no error banner if it fails. Only the newest request may change the screen.
  const fetchList = useCallback(
    async (silent: boolean) => {
      const request = ++latestRequest.current;
      try {
        const response = await api.get<{ items: Event[] }>('/events');
        if (request === latestRequest.current) setItems(response.items);
      } catch (caught) {
        if (!silent && request === latestRequest.current) {
          setLoadError(caught instanceof ApiError ? caught : new ApiError(0, 'NETWORK', NETWORK_MESSAGE));
        }
      } finally {
        if (request === latestRequest.current) setLoading(false);
      }
    },
    [api],
  );

  // Load when the page opens. Starting from a timer keeps the effect free of synchronous state updates.
  useEffect(() => {
    const timer = window.setTimeout(() => void fetchList(false), 0);
    return () => window.clearTimeout(timer);
  }, [fetchList]);

  // Re-render every 30 seconds so an event is marked Started the moment it starts.
  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  function retry() {
    setLoading(true);
    setLoadError(null);
    void fetchList(false);
  }

  function open(next: Dialogs) {
    setNotice('');
    setProblem('');
    setDialog(next);
  }

  function done(message: string) {
    setDialog(null);
    setNotice(message);
    void fetchList(true);
  }

  function stale(message: string) {
    setDialog(null);
    setProblem(message);
    void fetchList(true);
  }

  const now = clock.now();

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
      <div className="flex items-center justify-between gap-base">
        <p role="status" className="font-body text-body-md text-ink empty:hidden">
          {notice}
        </p>
        <button type="button" onClick={() => open({ kind: 'create' })} className={`${primaryButton} ml-auto`}>
          New event
        </button>
      </div>
      {problem && (
        <p role="alert" className={alertClass}>
          {problem}
        </p>
      )}

      {loading && items.length === 0 && !loadError && (
        <div className="flex flex-col gap-base">
          <span className="sr-only">Loading events</span>
          {[1, 2, 3].map((row) => (
            <div key={row} aria-hidden="true" className="h-[72px] rounded border border-line bg-surface" />
          ))}
        </div>
      )}

      {loadError && (
        <div role="alert" className={alertClass}>
          <p>{loadError.message}</p>
          <button type="button" onClick={retry} className={`${secondaryButton} mt-base`}>
            Retry
          </button>
        </div>
      )}

      {!loading && !loadError && items.length === 0 && (
        <section className="flex flex-col items-center gap-md rounded border border-line bg-surface p-2xl text-center">
          <p className="font-body text-body-lg text-ink">No upcoming events yet.</p>
        </section>
      )}

      {items.length > 0 && <EventsTable items={items} now={now} onAction={(kind, event) => open({ kind, event })} />}

      {dialog?.kind === 'create' && (
        <EventFormDialog
          onClose={() => setDialog(null)}
          onSaved={(saved) => done(`Event ${saved.code} created.`)}
          onStale={stale}
        />
      )}
      {dialog?.kind === 'edit' && (
        <EventFormDialog
          event={dialog.event}
          onClose={() => setDialog(null)}
          onSaved={(saved) => done(`Event ${saved.code} updated.`)}
          onStale={stale}
        />
      )}
      {dialog?.kind === 'seats' && (
        <AddSeatsDialog
          event={dialog.event}
          onClose={() => setDialog(null)}
          onAdded={(added, saved) => done(`Added ${plural(added, 'seat')} to ${saved.code}. ${plural(saved.seats_available, 'seat')} available.`)}
          onStale={stale}
        />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteDialog event={dialog.event} onClose={() => setDialog(null)} onDeleted={() => done(`Event ${dialog.event.code} deleted.`)} onStale={stale} />
      )}
    </Page>
  );
}

const cell = 'px-base py-md font-body text-body-md text-ink max-md:flex max-md:items-start max-md:justify-between max-md:gap-base max-md:py-sm max-md:before:shrink-0 max-md:before:font-mono max-md:before:text-mono-sm max-md:before:text-muted max-md:before:uppercase max-md:before:content-[attr(data-label)]';
const headCell = 'px-base py-md text-left font-mono text-mono-sm font-medium tracking-wider text-muted uppercase';
const actionButton =
  'inline-flex min-h-[44px] items-center justify-center rounded border border-muted bg-surface px-md font-body text-label-md text-ink hover:bg-paper disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled-bg disabled:text-disabled-text';

interface EventsTableProps {
  items: Event[];
  now: Date;
  onAction: (kind: 'edit' | 'seats' | 'delete', event: Event) => void;
}

/** A table from 768px up. Below that the same markup stacks into one card per event. */
function EventsTable({ items, now, onAction }: EventsTableProps) {
  return (
    <div className="rounded border border-line bg-surface md:overflow-x-auto">
      <table role="table" aria-label="Events" className="w-full border-collapse max-md:block">
        <thead role="rowgroup" className="border-b border-line max-md:sr-only">
          <tr role="row">
            {['#', 'Code', 'Event', 'Date & time', 'Status', 'Price', 'Seats', 'Actions'].map((heading) => (
              <th key={heading} role="columnheader" scope="col" className={headCell}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="divide-y divide-line max-md:block">
          {items.map((event, position) => {
            const started = hasStarted(event.starts_at, now);
            const status = started ? 'Started' : event.seats_available === 0 ? 'Sold out' : 'Open';
            const tone = status === 'Open' ? 'text-open' : status === 'Sold out' ? 'text-sold-out' : 'text-started';
            return (
              <tr key={event.id} role="row" className="align-top max-md:flex max-md:flex-col max-md:p-xs">
                <td role="cell" data-label="#" className={`${cell} font-mono text-mono-sm text-muted tabular-nums`}>
                  {String(position + 1).padStart(2, '0')}
                </td>
                <td role="cell" data-label="Code" className={`${cell} font-mono text-mono-md`}>
                  {event.code}
                </td>
                <td role="cell" data-label="Event" className={cell}>
                  <div className="flex flex-col gap-xs max-md:items-end max-md:text-right">
                    <span className="font-headline text-title-md text-ink">{event.name}</span>
                    <p className="text-muted">{`${event.venue} · ${capitalise(event.category)}`}</p>
                  </div>
                </td>
                <td role="cell" data-label="Date & time" className={`${cell} tabular-nums`}>
                  <span>{formatDateTime(event.starts_at)}</span>
                </td>
                <td role="cell" data-label="Status" className={cell}>
                  <span className="inline-flex items-center gap-xs rounded border border-line bg-paper px-sm py-xs">
                    <span aria-hidden="true" className={`h-sm w-sm rounded-full ${status === 'Open' ? 'bg-open' : status === 'Sold out' ? 'bg-sold-out' : 'bg-started'}`} />
                    <span className={`font-mono text-mono-sm uppercase ${tone}`}>{status}</span>
                  </span>
                </td>
                <td role="cell" data-label="Price" className={`${cell} tabular-nums`}>
                  <span>{formatMoney(event.price, CURRENCY_CODE)}</span>
                </td>
                <td role="cell" data-label="Seats" className={`${cell} tabular-nums`}>
                  <span>{event.seats_available}</span>
                </td>
                <td role="cell" data-label="Actions" className={cell}>
                  <div className="flex flex-wrap gap-sm">
                    <button type="button" aria-label={`Edit ${event.code}`} disabled={started} onClick={() => onAction('edit', event)} className={actionButton}>
                      Edit
                    </button>
                    <button type="button" aria-label={`Add seats to ${event.code}`} disabled={started} onClick={() => onAction('seats', event)} className={actionButton}>
                      Add seats
                    </button>
                    <button type="button" aria-label={`Delete ${event.code}`} onClick={() => onAction('delete', event)} className={`${actionButton} border-error text-error`}>
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

interface AddSeatsDialogProps {
  event: Event;
  onClose: () => void;
  onAdded: (added: number, saved: Event) => void;
  onStale: (message: string) => void;
}

function AddSeatsDialog({ event, onClose, onAdded, onStale }: AddSeatsDialogProps) {
  const api = useApi();
  const inFlight = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [banner, setBanner] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function showError(message: string) {
    setError(message);
    inputRef.current?.focus();
  }

  async function submit(submitted: FormEvent) {
    submitted.preventDefault();
    if (inFlight.current) return;
    const problem = validateSeatsToAdd(text);
    if (problem) {
      setBanner(null);
      showError(problem);
      return;
    }
    inFlight.current = true;
    setPending(true);
    setError(undefined);
    setBanner(null);
    try {
      const added = Number(text.trim());
      onAdded(added, await api.post<Event>(`/events/${event.id}/add-seats`, { seats: added }));
    } catch (caught) {
      if (!(caught instanceof ApiError)) {
        setBanner(NETWORK_MESSAGE);
      } else if (caught.code === 'NETWORK' || caught.code === 'TIMEOUT') {
        // The seats may have been added. Trying again blind could add them twice.
        setBanner(SEATS_UNCERTAIN);
      } else if (caught.code === 'VALIDATION') {
        const { byField, leftOver } = serverFieldErrors(caught.fields, { seats: 'seats' as const });
        if (byField.seats) showError(byField.seats);
        setBanner(leftOver || !byField.seats ? caught.message : null);
      } else if (STALE_CODES.has(caught.code)) {
        onStale(caught.message);
      } else {
        setBanner(caught.message);
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title="Add seats" locked={pending}>
      <form noValidate onSubmit={(submitted) => void submit(submitted)} className="flex flex-col gap-base">
        <div className="flex flex-col gap-xs">
          <p className="font-body text-body-lg text-ink">{`${event.code} · ${event.name}`}</p>
          <p className="font-body text-body-md text-muted">{`${plural(event.seats_available, 'seat')} available now`}</p>
        </div>
        <Field id="add-seats" label="Seats to add" error={error}>
          {(aria) => (
            <input
              {...aria}
              ref={inputRef}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={String(MAX_SEATS).length + 6}
              value={text}
              onChange={(changed) => {
                setText(changed.target.value);
                setError(undefined);
              }}
              className={inputClass}
            />
          )}
        </Field>
        {banner && (
          <p role="alert" className={alertClass}>
            {banner}
          </p>
        )}
        <div className="flex items-center justify-end gap-sm pt-sm">
          <button type="button" disabled={pending} onClick={onClose} className={secondaryButton}>
            Cancel
          </button>
          <button type="submit" disabled={pending} className={primaryButton}>
            {pending ? 'Adding…' : 'Add seats'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

interface DeleteDialogProps {
  event: Event;
  onClose: () => void;
  onDeleted: () => void;
  onStale: (message: string) => void;
}

function DeleteDialog({ event, onClose, onDeleted, onStale }: DeleteDialogProps) {
  const api = useApi();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState(false); // the event has bookings, so asking again cannot work

  async function confirm() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      await api.delete(`/events/${event.id}`);
      onDeleted();
    } catch (caught) {
      if (!(caught instanceof ApiError)) {
        setError(NETWORK_MESSAGE);
      } else if (caught.code === 'HAS_BOOKINGS') {
        setRefused(true);
        setError(HAS_BOOKINGS_MESSAGE);
      } else if (caught.code === 'NOT_FOUND') {
        onStale(caught.message);
      } else {
        setError(caught.message);
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title="Delete event?" locked={pending}>
      <div className="flex flex-col gap-base">
        <p className="font-body text-body-lg text-muted">{`This removes ${event.code}, ${event.name} from the timetable. This can't be undone.`}</p>
        {error && (
          <p role="alert" className={alertClass}>
            {error}
          </p>
        )}
        <div className="flex items-center justify-end gap-sm pt-sm">
          <button type="button" disabled={pending} onClick={onClose} className={secondaryButton}>
            Keep event
          </button>
          <button
            type="button"
            disabled={pending || refused}
            onClick={() => void confirm()}
            className="inline-flex min-h-[44px] items-center justify-center rounded border border-error bg-error px-base py-sm font-body text-label-md text-on-error disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled-bg disabled:text-disabled-text"
          >
            {pending ? 'Deleting…' : 'Delete event'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
