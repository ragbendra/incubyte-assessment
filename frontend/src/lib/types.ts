export type Role = 'user' | 'admin';

export interface User {
  id: number;
  email: string;
  /** Empty or missing for accounts created before names were collected. */
  full_name?: string;
  role: Role;
}

export const CATEGORIES = ['concert', 'conference', 'sports', 'theatre'] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Event {
  id: number;
  code: string;
  name: string;
  venue: string;
  category: Category;
  starts_at: string;
  price: string;
  seats_available: number;
}

export type BookingStatus = 'confirmed' | 'cancelled';

/** The part of an event that a booking carries with it. */
export interface BookingEvent {
  id: number;
  name: string;
  venue: string;
  starts_at: string;
}

export interface Booking {
  id: number;
  event: BookingEvent;
  tickets: number;
  total_price: string;
  booked_at: string;
  status: BookingStatus;
}

/** Response of POST /api/auth/login. */
export interface LoginResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: User;
}
