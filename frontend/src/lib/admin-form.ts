import { hasStarted } from './events';
import { minorToString, toMinorUnits } from './format';
import { CATEGORIES, type Category, type Event } from './types';

/** What the event form inputs hold. Everything is text, exactly as typed. */
export interface EventFormValues {
  code: string;
  name: string;
  venue: string;
  category: Category | '';
  /** The value of a datetime-local input: YYYY-MM-DDTHH:mm in the browser timezone. */
  startsAt: string;
  price: string;
  seats: string;
}

export type EventField = keyof EventFormValues;
export type EventFormErrors = Partial<Record<EventField, string>>;

export const EMPTY_EVENT_FORM: EventFormValues = { code: '', name: '', venue: '', category: '', startsAt: '', price: '', seats: '' };

/** The order fields appear in the form, so the first problem is the first one on screen. */
export const FIELD_ORDER: EventField[] = ['code', 'name', 'venue', 'category', 'startsAt', 'price', 'seats'];

const CODE_PATTERN = /^[A-Za-z0-9-]{3,20}$/;
const WHOLE_NUMBER = /^\d{1,9}$/;
export const MAX_SEATS = 100_000;

const pad = (value: number) => String(value).padStart(2, '0');

/** An ISO time as a datetime-local value in the browser timezone. */
export function toLocalInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function eventToForm(event: Event): EventFormValues {
  return {
    code: event.code,
    name: event.name,
    venue: event.venue,
    category: event.category,
    startsAt: toLocalInput(event.starts_at),
    price: event.price,
    seats: '',
  };
}

/** Catches obvious mistakes before a request is sent. The server still validates everything. */
export function validateEventForm(values: EventFormValues, now: Date, withSeats: boolean): EventFormErrors {
  const errors: EventFormErrors = {};

  const code = values.code.trim();
  if (!code) errors.code = 'Enter an event code.';
  else if (!CODE_PATTERN.test(code)) errors.code = 'Use 3 to 20 letters, digits or hyphens.';

  for (const field of ['name', 'venue'] as const) {
    const text = values[field].trim();
    if (!text) errors[field] = field === 'name' ? 'Enter a name.' : 'Enter a venue.';
    else if (text.length > 120) errors[field] = 'Use 120 characters or fewer.';
  }

  if (!(CATEGORIES as readonly string[]).includes(values.category)) errors.category = 'Choose a category.';

  const start = Date.parse(values.startsAt);
  if (!values.startsAt || Number.isNaN(start)) errors.startsAt = 'Choose a date and time.';
  else if (hasStarted(new Date(start).toISOString(), now)) errors.startsAt = 'Choose a time in the future.';

  const price = values.price.trim();
  if (!price) errors.price = 'Enter a price.';
  else if (toMinorUnits(price) === null) errors.price = 'Use a price like 34.00, with up to 2 decimal places.';

  if (withSeats) {
    const seats = values.seats.trim();
    if (!seats) errors.seats = 'Enter the number of seats.';
    else if (!WHOLE_NUMBER.test(seats) || Number(seats) > MAX_SEATS) errors.seats = 'Use a whole number from 0 to 100,000.';
  }
  return errors;
}

/** The request body for a form that passed validateEventForm. */
export function toEventPayload(values: EventFormValues, withSeats: boolean) {
  const payload = {
    code: values.code.trim(),
    name: values.name.trim(),
    venue: values.venue.trim(),
    category: values.category,
    starts_at: new Date(values.startsAt).toISOString(),
    price: minorToString(toMinorUnits(values.price.trim()) ?? 0),
  };
  return withSeats ? { ...payload, seats_available: Number(values.seats.trim()) } : payload;
}

/** The error for the Add seats field, or null when the text is a whole number from 1 to 100,000. */
export function validateSeatsToAdd(text: string): string | null {
  const value = text.trim();
  if (!value) return 'Enter how many seats to add.';
  if (!WHOLE_NUMBER.test(value) || Number(value) < 1 || Number(value) > MAX_SEATS) return 'Use a whole number from 1 to 100,000.';
  return null;
}
