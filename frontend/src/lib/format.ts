// Money is handled as whole minor units (paise, cents). Floats are never used for amounts.

const MONEY_PATTERN = /^\d{1,7}(?:\.\d{1,2})?$/;

/** "34.1" -> 3410. Returns null unless the text is money: up to 7 digits, up to 2 decimals. */
export function toMinorUnits(value: string): number | null {
  if (!MONEY_PATTERN.test(value)) return null;
  const [whole = '0', fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/** 3410 -> "34.10" */
export function minorToString(minor: number): string {
  const whole = Math.floor(minor / 100);
  const cents = minor % 100;
  return `${whole}.${String(cents).padStart(2, '0')}`;
}

/** price x tickets as a two-place string, calculated in whole minor units. */
export function totalPrice(price: string, tickets: number): string {
  const minor = toMinorUnits(price);
  if (minor === null) throw new TypeError(`Not a price: ${price}`);
  if (!Number.isInteger(tickets) || tickets < 1) throw new TypeError(`Not a ticket count: ${tickets}`);
  return minorToString(minor * tickets);
}

/** "34.00" -> "₹34.00". A zero price shows as "Free". */
export function formatMoney(price: string, currency: string): string {
  const minor = toMinorUnits(price);
  if (minor === null) return price;
  if (minor === 0) return 'Free';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minorToString(minor) as `${number}`); // an exact decimal string, never a float
}

// Dates are stored as UTC and shown in the browser timezone on a 24-hour clock.

export interface DateOptions {
  /** IANA name. Defaults to the browser timezone. Tests pass one to stay deterministic. */
  timeZone?: string;
}

function toDate(value: string | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

function partsOf(value: string | Date, options: DateOptions): Record<string, string> {
  const formatter = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: options.timeZone,
  });
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(toDate(value))) parts[part.type] = part.value;
  return parts;
}

/** "21:30" */
export function formatTime(value: string | Date, options: DateOptions = {}): string {
  const p = partsOf(value, options);
  return `${p.hour}:${p.minute}`;
}

/** "GMT-08", "GMT+05:45" or "GMT". Follows daylight saving for the date given. */
export function formatTimezone(value: string | Date, options: DateOptions = {}): string {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZoneName: 'shortOffset',
    timeZone: options.timeZone,
  });
  const name = formatter.formatToParts(toDate(value)).find((part) => part.type === 'timeZoneName')?.value ?? 'GMT';
  const match = /^GMT([+\-−])(\d{1,2})(?::(\d{2}))?$/.exec(name);
  if (!match) return 'GMT';
  const [, sign, hours = '0', minutes] = match;
  if (Number(hours) === 0 && Number(minutes ?? 0) === 0) return 'GMT';
  return `GMT${sign === '+' ? '+' : '-'}${hours.padStart(2, '0')}${minutes ? `:${minutes}` : ''}`;
}

/** "Thu 10 Dec 2026" */
export function formatDayHeading(value: string | Date, options: DateOptions = {}): string {
  const p = partsOf(value, options);
  return `${p.weekday} ${p.day} ${p.month} ${p.year}`;
}

/** "Thu 10 Dec 2026, 21:30 GMT-08" */
export function formatDateTime(value: string | Date, options: DateOptions = {}): string {
  return `${formatDayHeading(value, options)}, ${formatTime(value, options)} ${formatTimezone(value, options)}`;
}

/** 42 -> "BK-000042". Shown in the interface only; the API and database use the plain id. */
export function formatReference(bookingId: number): string {
  return `BK-${String(bookingId).padStart(6, '0')}`;
}
