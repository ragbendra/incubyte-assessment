import { CATEGORIES } from './types';
import { minorToString, toMinorUnits } from './format';

/** What the filter inputs hold. An empty string means "not set". */
export interface EventFilters {
  q: string;
  category: string;
  dateFrom: string; // YYYY-MM-DD
  dateTo: string; // YYYY-MM-DD
  priceMin: string;
  priceMax: string;
}

export const EMPTY_FILTERS: EventFilters = {
  q: '',
  category: '',
  dateFrom: '',
  dateTo: '',
  priceMin: '',
  priceMax: '',
};

/** Returns a YYYY-MM-DD value only if it names a real calendar day. */
function parseCalendarDay(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const check = new Date(y, m - 1, d);
  if (check.getFullYear() !== y || check.getMonth() !== m - 1 || check.getDate() !== d) return null;
  return value;
}

function priceParam(value: string): string | null {
  const minor = toMinorUnits(value.trim());
  return minor === null ? null : minorToString(minor);
}

/**
 * Turns the filter inputs into GET /api/events/search parameters.
 * Anything blank or invalid is left out. Checking that ranges make sense is the screen's job.
 */
export function filtersToQuery(filters: EventFilters): Record<string, string> {
  const query: Record<string, string> = {};

  const q = filters.q.trim();
  if (q) query.q = q;

  if ((CATEGORIES as readonly string[]).includes(filters.category)) query.category = filters.category;

  const from = parseCalendarDay(filters.dateFrom);
  if (from) query.date_from = from;

  const to = parseCalendarDay(filters.dateTo);
  if (to) query.date_to = to;

  const priceMin = priceParam(filters.priceMin);
  if (priceMin !== null) query.price_min = priceMin;

  const priceMax = priceParam(filters.priceMax);
  if (priceMax !== null) query.price_max = priceMax;

  return query;
}
