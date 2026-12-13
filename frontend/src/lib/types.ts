export type Role = 'user' | 'admin';

export interface User {
  id: number;
  email: string;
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

/** Response of POST /api/auth/login. */
export interface LoginResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: User;
}
