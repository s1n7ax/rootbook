import type { Interval } from './model.ts';

const day = 86_400_000;

function parse(date: string): Date {
	return new Date(date + 'T00:00:00Z');
}

function format(d: Date): string {
	return d.toISOString().slice(0, 10);
}

/** Returns the date in a time zone. */
export function todayIn(timeZone: string, now = new Date()): string {
	return new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(now);
}

/** Returns how many days `to` is after `from`. */
export function daysBetween(from: string, to: string): number {
	return Math.round((parse(to).getTime() - parse(from).getTime()) / day);
}

export function addDays(date: string, n: number): string {
	return format(new Date(parse(date).getTime() + n * day));
}

/** A month later than the 31st is the last day of a shorter month. */
export function addMonths(date: string, n: number): string {
	const d = parse(date);
	const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0)).getUTCDate();
	return format(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, Math.min(d.getUTCDate(), last))));
}

export function add(date: string, every: Interval): string {
	if (every.unit === 'month') return addMonths(date, every.n);
	return addDays(date, every.unit === 'week' ? 7 * every.n : every.n);
}

const styles = {
	/** Sat 26 Dec */
	short: { weekday: 'short', day: 'numeric', month: 'short' },
	/** 26 Dec 2026 */
	long: { day: 'numeric', month: 'short', year: 'numeric' },
	/** Saturday 26 December */
	full: { weekday: 'long', day: 'numeric', month: 'long' },
} as const;

export function show(date: string, style: keyof typeof styles = 'long'): string {
	return new Intl.DateTimeFormat('en-GB', { ...styles[style], timeZone: 'UTC' })
		.format(parse(date))
		.replace(',', '');
}

export function showInterval(every: Interval): string {
	return every.n === 1 ? `every ${every.unit}` : `every ${every.n} ${every.unit}s`;
}

/** Says when a date is, seen from today. */
export function showDue(date: string, today: string): string {
	const n = daysBetween(today, date);
	if (n < 0) return n === -1 ? '1 day late' : `${-n} days late`;
	if (n === 0) return 'Today';
	return n === 1 ? 'Tomorrow' : `In ${n} days`;
}
