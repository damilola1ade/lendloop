import { z } from 'zod';
export const categories = ['Power tools', 'Garden', 'Kitchen', 'Camping', 'Hand tools', 'Other'] as const;
export const conditions = ['Like new', 'Good', 'Fair'] as const;
export const statuses = ['pending', 'approved', 'declined', 'cancelled', 'returned', 'expired'] as const;
export type Status = typeof statuses[number];
const plain = (min: number, max: number) => z.string().trim().min(min).max(max).refine(s => !/[\x00-\x1f\x7f<>]/.test(s), 'Use plain text without markup or control characters.');
export const listingSchema = z.object({ name: plain(2, 80).transform(s => s.replace(/\s+/g, ' ')), category: z.enum(categories), condition: z.enum(conditions), description: plain(10, 400) }).strict();
export type Listing = z.infer<typeof listingSchema>;
export function parseDay(s: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('INVALID_RANGE');
  const value = Date.parse(s + 'T00:00:00Z');
  if (!Number.isFinite(value) || new Date(value).toISOString().slice(0, 10) !== s) throw new Error('INVALID_RANGE');
  return value / 86400000;
}
export const addDays = (s: string, n: number) => new Date((parseDay(s) + n) * 86400000).toISOString().slice(0, 10);
export const days = (a: string, b: string) => parseDay(b) - parseDay(a) + 1;
export function boardDay(now = Date.now(), zone = process.env.BOARD_TIMEZONE || 'UTC'): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const p = (key: string) => parts.find(v => v.type === key)!.value;
  return `${p('year')}-${p('month')}-${p('day')}`;
}
export function validateRange(start: string, end: string, today: string) {
  const length = days(start, end);
  if (length < 1 || length > 14 || start < today || end > addDays(today, 90)) throw new Error('INVALID_RANGE');
  return length;
}
export const overlaps = (a: string, b: string, x: string, y: string) => a <= y && x <= b;
export function statusLabel(l: { status: Status; end: string }, today: string) { return l.status === 'approved' && l.end < today ? 'Overdue' : l.status[0].toUpperCase() + l.status.slice(1); }
export const eventTemplates = { 'request.created': 'created', 'request.approved': 'approved', 'request.declined': 'declined', 'request.cancelled': 'cancelled', 'request.expired': 'expired', 'loan.returned': 'returned' } as const;
export type EventKind = keyof typeof eventTemplates;
export function retryDelay(attempt: number, retryAfter = 0, random = Math.random) { return Math.min(7200000, Math.max(retryAfter, [10000, 60000, 300000, 1800000, 7200000][Math.min(attempt, 4)] * (0.85 + random() * 0.3))); }
