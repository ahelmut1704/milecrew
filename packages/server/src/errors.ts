export type ErrorCode = 'unauthenticated' | 'forbidden' | 'not_found' | 'invalid' | 'conflict' | 'rate_limited' | 'unavailable_in_market' | 'closed' | 'payment_required';
const STATUS: Record<ErrorCode, number> = { unauthenticated: 401, forbidden: 403, not_found: 404, invalid: 400, conflict: 409, rate_limited: 429, unavailable_in_market: 451, closed: 409, payment_required: 402 };
export class AppError extends Error {
  status: number;
  constructor(public code: ErrorCode, message: string, public details?: unknown) {
    super(message);
    this.status = STATUS[code];
  }
}
export const notFound = (what: string) => new AppError('not_found', `${what} not found`);
export const forbidden = (msg = 'Not allowed') => new AppError('forbidden', msg);
