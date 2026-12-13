import { useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { Dialog } from '../components/Dialog';
import { ApiError, type FieldError } from '../lib/api';
import { useApi } from '../lib/api-context';
import { EMPTY_EVENT_FORM, FIELD_ORDER, eventToForm, toEventPayload, validateEventForm, type EventField, type EventFormErrors } from '../lib/admin-form';
import { useClock } from '../lib/clock';
import { CURRENCY_CODE } from '../lib/config';
import { CATEGORIES, type Event } from '../lib/types';

const NETWORK_MESSAGE = "Can't reach the server. Check your connection and try again.";
/** The server says this event can no longer be changed, or is gone. The list behind is out of date. */
const STALE_CODES = new Set(['EVENT_STARTED', 'NOT_FOUND']);

export const inputClass = 'min-h-[44px] w-full rounded border border-muted bg-paper px-md py-sm font-body text-body-lg text-ink';
export const secondaryButton =
  'inline-flex min-h-[44px] items-center justify-center rounded border border-muted bg-surface px-base py-sm font-body text-label-md text-ink hover:bg-paper disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled-bg disabled:text-disabled-text';
export const primaryButton =
  'inline-flex min-h-[44px] items-center justify-center rounded border border-primary bg-primary px-base py-sm font-body text-label-md text-on-primary disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled-bg disabled:text-disabled-text';
export const alertClass = 'rounded border border-error bg-error-surface p-base font-body text-body-md text-on-error-surface';

/** The form field that a server `loc` such as ["body", "seats_available"] belongs to. */
const SERVER_FIELDS: Record<string, EventField> = {
  code: 'code',
  name: 'name',
  venue: 'venue',
  category: 'category',
  starts_at: 'startsAt',
  price: 'price',
  seats_available: 'seats',
};

/** Splits a 422 into messages for the fields we show and whether anything else was left over. */
export function serverFieldErrors<F extends string>(fields: FieldError[] | undefined, known: Record<string, F>): { byField: Partial<Record<F, string>>; leftOver: boolean } {
  const byField: Partial<Record<F, string>> = {};
  let leftOver = false;
  for (const entry of fields ?? []) {
    const name = 'loc' in entry ? entry.loc.at(-1) : entry.field;
    const message = 'loc' in entry ? entry.msg : entry.message;
    const target = name === undefined ? undefined : known[name];
    if (target === undefined) leftOver = true;
    else byField[target] ??= message;
  }
  return { byField, leftOver };
}

interface FieldProps {
  id: string;
  label: string;
  error?: string;
  children: (aria: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode;
}

/** A visible label, the control, and its error underneath, linked for screen readers. */
export function Field({ id, label, error, children }: FieldProps) {
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-xs">
      <label htmlFor={id} className="font-body text-label-md text-ink">
        {label}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? errorId : undefined })}
      {error && (
        <p id={errorId} className="font-body text-body-md text-error">
          {error}
        </p>
      )}
    </div>
  );
}

interface EventFormDialogProps {
  /** Without an event the form creates one. With an event it edits that event and has no seats field. */
  event?: Event;
  onClose: () => void;
  onSaved: (saved: Event, mode: 'create' | 'edit') => void;
  /** The server says the event started or is gone. */
  onStale: (message: string) => void;
}

export function EventFormDialog({ event, onClose, onSaved, onStale }: EventFormDialogProps) {
  const api = useApi();
  const clock = useClock();
  const mode = event ? 'edit' : 'create';
  const creating = mode === 'create';
  const inFlight = useRef(false);
  const [values, setValues] = useState(() => (event ? eventToForm(event) : EMPTY_EVENT_FORM));
  const [errors, setErrors] = useState<EventFormErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const refs: Record<EventField, RefObject<HTMLInputElement | HTMLSelectElement | null>> = {
    code: useRef(null),
    name: useRef(null),
    venue: useRef(null),
    category: useRef(null),
    startsAt: useRef(null),
    price: useRef(null),
    seats: useRef(null),
  };

  function change(field: EventField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  }

  function showErrors(found: EventFormErrors) {
    setErrors(found);
    const first = FIELD_ORDER.find((field) => found[field]);
    if (first) refs[first].current?.focus();
  }

  async function submit(submitted: FormEvent) {
    submitted.preventDefault();
    if (inFlight.current) return;
    const found = validateEventForm(values, clock.now(), creating);
    if (FIELD_ORDER.some((field) => found[field])) {
      setBanner(null);
      showErrors(found);
      return;
    }
    inFlight.current = true;
    setPending(true);
    setErrors({});
    setBanner(null);
    try {
      const payload = toEventPayload(values, creating);
      const saved = event ? await api.put<Event>(`/events/${event.id}`, payload) : await api.post<Event>('/events', payload);
      onSaved(saved, mode);
    } catch (caught) {
      if (!(caught instanceof ApiError)) {
        setBanner(NETWORK_MESSAGE);
      } else if (caught.code === 'EVENT_CODE_TAKEN') {
        showErrors({ code: caught.message });
      } else if (caught.code === 'VALIDATION') {
        const { byField, leftOver } = serverFieldErrors(caught.fields, SERVER_FIELDS);
        showErrors(byField);
        setBanner(leftOver || Object.keys(byField).length === 0 ? caught.message : null);
      } else if (!creating && STALE_CODES.has(caught.code)) {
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
    <Dialog open onClose={onClose} title={creating ? 'New event' : 'Edit event'} locked={pending}>
      <form noValidate onSubmit={(submitted) => void submit(submitted)} className="flex flex-col gap-base">
        <Field id="event-code" label="Event code" error={errors.code}>
          {(aria) => <input {...aria} ref={refs.code as RefObject<HTMLInputElement>} type="text" autoComplete="off" value={values.code} onChange={(e) => change('code', e.target.value)} className={`${inputClass} font-mono`} />}
        </Field>
        <Field id="event-name" label="Name" error={errors.name}>
          {(aria) => <input {...aria} ref={refs.name as RefObject<HTMLInputElement>} type="text" autoComplete="off" value={values.name} onChange={(e) => change('name', e.target.value)} className={inputClass} />}
        </Field>
        <Field id="event-venue" label="Venue" error={errors.venue}>
          {(aria) => <input {...aria} ref={refs.venue as RefObject<HTMLInputElement>} type="text" autoComplete="off" value={values.venue} onChange={(e) => change('venue', e.target.value)} className={inputClass} />}
        </Field>
        <Field id="event-category" label="Category" error={errors.category}>
          {(aria) => (
            <select {...aria} ref={refs.category as RefObject<HTMLSelectElement>} value={values.category} onChange={(e) => change('category', e.target.value)} className={inputClass}>
              <option value="">Select a category</option>
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {category.charAt(0).toUpperCase() + category.slice(1)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field id="event-starts-at" label="Date and time" error={errors.startsAt}>
          {(aria) => <input {...aria} ref={refs.startsAt as RefObject<HTMLInputElement>} type="datetime-local" value={values.startsAt} onChange={(e) => change('startsAt', e.target.value)} className={inputClass} />}
        </Field>
        <Field id="event-price" label={`Price (${CURRENCY_CODE})`} error={errors.price}>
          {(aria) => <input {...aria} ref={refs.price as RefObject<HTMLInputElement>} type="text" autoComplete="off" value={values.price} onChange={(e) => change('price', e.target.value)} className={inputClass} />}
        </Field>
        {creating && (
          <Field id="event-seats" label="Seats" error={errors.seats}>
            {(aria) => <input {...aria} ref={refs.seats as RefObject<HTMLInputElement>} type="text" inputMode="numeric" autoComplete="off" value={values.seats} onChange={(e) => change('seats', e.target.value)} className={inputClass} />}
          </Field>
        )}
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
            {pending ? 'Saving…' : creating ? 'Create event' : 'Save changes'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
