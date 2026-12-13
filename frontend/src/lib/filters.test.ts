import { describe, expect, it } from 'vitest';
import { EMPTY_FILTERS, filtersToQuery, type EventFilters } from './filters';

const withFilters = (patch: Partial<EventFilters>): EventFilters => ({ ...EMPTY_FILTERS, ...patch });

describe('filtersToQuery', () => {
  it('sends nothing when no filter is set', () => {
    expect(filtersToQuery(EMPTY_FILTERS)).toEqual({});
  });

  it('trims the search text and sends it as q', () => {
    expect(filtersToQuery(withFilters({ q: '  jazz  ' }))).toEqual({ q: 'jazz' });
  });

  it('leaves out search text that is only spaces', () => {
    expect(filtersToQuery(withFilters({ q: '   ' }))).toEqual({});
  });

  it('sends a known category and leaves out an unknown one', () => {
    expect(filtersToQuery(withFilters({ category: 'theatre' }))).toEqual({ category: 'theatre' });
    expect(filtersToQuery(withFilters({ category: 'jazz' }))).toEqual({});
  });

  it('sends the from date in the API calendar-date format', () => {
    expect(filtersToQuery(withFilters({ dateFrom: '2026-12-10' }))).toEqual({
      date_from: '2026-12-10',
    });
  });

  it('sends the to date in the API calendar-date format', () => {
    expect(filtersToQuery(withFilters({ dateTo: '2026-12-10' }))).toEqual({
      date_to: '2026-12-10',
    });
  });

  it('leaves out dates that are not real calendar days', () => {
    expect(filtersToQuery(withFilters({ dateFrom: '2026-02-30' }))).toEqual({});
    expect(filtersToQuery(withFilters({ dateTo: 'tomorrow' }))).toEqual({});
  });

  it('writes prices with two places', () => {
    expect(filtersToQuery(withFilters({ priceMin: '10', priceMax: '25.5' }))).toEqual({
      price_min: '10.00',
      price_max: '25.50',
    });
  });

  it('keeps a price of zero', () => {
    expect(filtersToQuery(withFilters({ priceMin: '0' }))).toEqual({ price_min: '0.00' });
  });

  it('leaves out prices that are not money', () => {
    expect(filtersToQuery(withFilters({ priceMin: 'abc', priceMax: '-5' }))).toEqual({});
    expect(filtersToQuery(withFilters({ priceMax: '1.234' }))).toEqual({});
  });

  it('combines every filter', () => {
    expect(
      filtersToQuery({
        q: 'hall',
        category: 'concert',
        dateFrom: '2026-12-10',
        dateTo: '2026-12-12',
        priceMin: '0',
        priceMax: '50',
      }),
    ).toEqual({
      q: 'hall',
      category: 'concert',
      date_from: '2026-12-10',
      date_to: '2026-12-12',
      price_min: '0.00',
      price_max: '50.00',
    });
  });
});
